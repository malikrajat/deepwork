//! Offline voice recognition support: local DSP, in-memory ring buffer, encrypted
//! temporary audio cache and an embedded Whisper.cpp engine.
//!
//! Nothing in this module opens a network connection. Speech inference runs the
//! whisper.cpp engine compiled into the application against the bundled GGML
//! model (`resources/voice/models/ggml-small-q5_1.bin`), with an optional override
//! in the app data `voice/models` folder. No sidecar executable is downloaded or
//! launched. Temporary audio payloads are encrypted with XChaCha20 and a
//! device-local key before touching disk, and are removed when they expire.

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chacha20::cipher::{KeyIvInit, StreamCipher};
use chacha20::XChaCha20;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Once};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

pub const VOICE_EVENT: &str = "deepwork:voice";
pub const TARGET_SAMPLE_RATE: u32 = 16_000;
pub const MAX_CACHE_BYTES: u64 = 64 * 1024 * 1024;
/// The GGML model shipped with the installer as a Tauri resource. Small q5_1
/// handles distant laptop microphones and accented speech much better than
/// Tiny or Base while still fitting in the installer.
pub const BUNDLED_MODEL_FILE: &str = "ggml-small-q5_1.bin";
const DEFAULT_CACHE_TTL_SECS: u64 = 300;
const MIN_CACHE_TTL_SECS: u64 = 30;
const MAX_CACHE_TTL_SECS: u64 = 3_600;
const CACHE_MAGIC: &[u8; 5] = b"DWVA2";
const WAVEFORM_BARS: usize = 24;
const PRIMARY_LANGUAGES: [&str; 9] = ["en", "hi", "es", "fr", "de", "pt", "ja", "zh", "ar"];
/// Upper bound on PCM bytes accepted over IPC for one transcription request.
/// UI utterances are a few seconds at 16 kHz; 16 MB is many minutes of audio
/// and only exists to stop a malformed/hostile payload exhausting memory.
const MAX_PCM_TRANSPORT_BYTES: usize = 16 * 1024 * 1024;
/// Upper bound on one cached audio clip (base64 length is checked before decode).
const MAX_CACHE_AUDIO_BASE64_CHARS: usize = 16 * 1024 * 1024;
const MAX_CACHE_AUDIO_BYTES: usize = 12 * 1024 * 1024;
/// One WebView audio callback is a few thousand samples; anything larger is
/// not a live frame and is refused before resampling allocates a second copy.
const MAX_AUDIO_CHUNK_SAMPLES: usize = 192_000;
/// Supported sample rates for one-shot transcription requests. Keeping the
/// same range as live audio chunks means a malformed rate cannot make the
/// resampler amplify a small payload into an unbounded allocation.
const MIN_TRANSCRIPTION_SAMPLE_RATE: u32 = 8_000;
const MAX_TRANSCRIPTION_SAMPLE_RATE: u32 = 192_000;
/// Longest single utterance accepted for transcription.
const MAX_TRANSCRIPTION_SECONDS: u64 = 600;

// ── In-memory ring buffer and DSP ───────────────────────────────────────────

/// Fixed-capacity float ring buffer. Writing past capacity overwrites the
/// oldest samples in place, so a session never grows without bound.
pub struct RingBuffer {
    data: Vec<f32>,
    write_index: usize,
    length: usize,
    overwritten: u64,
}

impl RingBuffer {
    pub fn new(capacity: usize) -> Self {
        let capacity = capacity.max(1);
        Self {
            data: vec![0.0; capacity],
            write_index: 0,
            length: 0,
            overwritten: 0,
        }
    }

    pub fn push(&mut self, samples: &[f32]) {
        let capacity = self.data.len();
        for sample in samples {
            self.data[self.write_index] = if sample.is_finite() { *sample } else { 0.0 };
            self.write_index = (self.write_index + 1) % capacity;
            if self.length < capacity {
                self.length += 1;
            } else {
                self.overwritten += 1;
            }
        }
    }

    pub fn len(&self) -> usize {
        self.length
    }

    #[cfg(test)]
    pub fn is_empty(&self) -> bool {
        self.length == 0
    }

    #[cfg(test)]
    pub fn overwritten(&self) -> u64 {
        self.overwritten
    }

    /// Oldest-to-newest copy of the buffered audio.
    #[cfg(test)]
    pub fn snapshot(&self) -> Vec<f32> {
        if self.length < self.data.len() {
            return self.data[..self.length].to_vec();
        }
        let mut output = Vec::with_capacity(self.length);
        output.extend_from_slice(&self.data[self.write_index..]);
        output.extend_from_slice(&self.data[..self.write_index]);
        output
    }

    /// The newest `count` samples, oldest first.
    #[cfg(test)]
    pub fn recent(&self, count: usize) -> Vec<f32> {
        let all = self.snapshot();
        if count == 0 || count >= all.len() {
            return all;
        }
        all[all.len() - count..].to_vec()
    }

    #[cfg(test)]
    pub fn clear(&mut self) {
        self.data.fill(0.0);
        self.write_index = 0;
        self.length = 0;
        self.overwritten = 0;
    }
}

#[derive(Clone, Debug)]
pub struct DspConfig {
    pub sample_rate: u32,
    pub noise_suppression: bool,
    pub echo_cancellation: bool,
    pub voice_activity_detection: bool,
    pub sensitivity: String,
    pub ring_capacity_seconds: f32,
}

impl Default for DspConfig {
    fn default() -> Self {
        Self {
            sample_rate: TARGET_SAMPLE_RATE,
            noise_suppression: true,
            echo_cancellation: true,
            voice_activity_detection: true,
            sensitivity: "balanced".to_string(),
            ring_capacity_seconds: 12.0,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameReport {
    pub rms: f32,
    pub db: f32,
    pub noise_floor_db: f32,
    pub snr_db: f32,
    pub gain: f32,
    pub suppression_db: f32,
    pub echo_suppressed: bool,
    pub vad_active: bool,
    pub speech_detected: bool,
    pub speech_start: bool,
    pub speech_end: bool,
    pub speech_ratio: f32,
    pub buffered_samples: usize,
    pub buffered_ms: u32,
    pub waveform: Vec<f32>,
}

fn round_to(value: f32, digits: i32) -> f32 {
    let factor = 10f32.powi(digits);
    (value * factor).round() / factor
}

fn compute_rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum: f32 = samples
        .iter()
        .map(|sample| {
            let value = if sample.is_finite() { *sample } else { 0.0 };
            value * value
        })
        .sum();
    (sum / samples.len() as f32).sqrt()
}

fn rms_to_db(rms: f32) -> f32 {
    if !rms.is_finite() || rms <= 0.000_001 {
        return -120.0;
    }
    round_to(20.0 * rms.log10(), 1)
}

fn waveform_bars(samples: &[f32]) -> Vec<f32> {
    let mut output = vec![0.0; WAVEFORM_BARS];
    if samples.is_empty() {
        return output;
    }
    for (bar, slot) in output.iter_mut().enumerate() {
        let start = bar * samples.len() / WAVEFORM_BARS;
        let end = ((bar + 1) * samples.len() / WAVEFORM_BARS).max(start + 1);
        let mut peak = 0.0f32;
        for sample in &samples[start..end.min(samples.len())] {
            let value = sample.abs();
            if value.is_finite() && value > peak {
                peak = value;
            }
        }
        *slot = round_to((peak * 4.0).min(1.0), 2);
    }
    output
}

fn vad_threshold_multiplier(sensitivity: &str) -> f32 {
    match sensitivity {
        "low" => 3.8,
        "high" => 1.7,
        _ => 2.6,
    }
}

fn vad_start_frames(sensitivity: &str) -> u32 {
    match sensitivity {
        "low" => 3,
        "high" => 1,
        _ => 2,
    }
}

fn vad_end_frames(sensitivity: &str) -> u32 {
    match sensitivity {
        "low" => 16,
        "high" => 8,
        _ => 12,
    }
}

/// Local DSP processor mirroring `VoiceDspProcessor` in the frontend.
pub struct DspProcessor {
    config: DspConfig,
    ring: RingBuffer,
    noise_floor: f32,
    agc_gain: f32,
    speech_active: bool,
    start_run: u32,
    silence_run: u32,
    speech_frames: u64,
    total_frames: u64,
}

impl DspProcessor {
    pub fn new(config: DspConfig) -> Self {
        let capacity = (config.sample_rate as f32 * config.ring_capacity_seconds.max(1.0)) as usize;
        Self {
            config,
            ring: RingBuffer::new(capacity),
            noise_floor: 0.004,
            agc_gain: 1.0,
            speech_active: false,
            start_run: 0,
            silence_run: 0,
            speech_frames: 0,
            total_frames: 0,
        }
    }

    pub fn process_frame(&mut self, frame: &[f32], echo_reference: f32) -> FrameReport {
        let raw_rms = compute_rms(frame);
        self.total_frames += 1;

        if raw_rms <= 0.0 {
            self.noise_floor = (self.noise_floor * 0.98).max(0.0005);
        } else if !self.speech_active && raw_rms < self.noise_floor * 2.5 {
            self.noise_floor = (self.noise_floor * 0.9 + raw_rms * 0.1).clamp(0.0005, 0.25);
        } else if raw_rms < self.noise_floor {
            self.noise_floor = (self.noise_floor * 0.95 + raw_rms * 0.05).clamp(0.0005, 0.25);
        }

        let reference = if echo_reference.is_finite() {
            echo_reference.max(0.0)
        } else {
            0.0
        };
        let echo_active = self.config.echo_cancellation && reference > 0.02;
        let echo_gain = if echo_active {
            (1.0 - reference * 2.5).clamp(0.2, 0.95)
        } else {
            1.0
        };
        let echo_suppressed = echo_active && raw_rms <= reference * 1.1;
        let threshold = self.noise_floor * vad_threshold_multiplier(&self.config.sensitivity);

        let noise_gain = if self.config.noise_suppression {
            let gate = (self.noise_floor * 1.4).max(0.001);
            let ratio = raw_rms / gate;
            if ratio >= 1.5 {
                1.0
            } else {
                0.12 + 0.88 * ((ratio - 0.5) / 1.0).clamp(0.0, 1.0)
            }
        } else {
            1.0
        };

        let mut speech_start = false;
        let mut speech_end = false;
        let mut voiced = raw_rms > 0.0008 && !echo_suppressed;
        if self.config.voice_activity_detection {
            voiced = voiced && raw_rms >= threshold;
            let start_needed = vad_start_frames(&self.config.sensitivity);
            let end_needed = vad_end_frames(&self.config.sensitivity);
            if !self.speech_active {
                self.start_run = if voiced { self.start_run + 1 } else { 0 };
                if self.start_run >= start_needed {
                    self.speech_active = true;
                    self.start_run = 0;
                    self.silence_run = 0;
                    speech_start = true;
                }
            } else if voiced {
                self.silence_run = 0;
            } else {
                self.silence_run += 1;
                if self.silence_run >= end_needed {
                    self.speech_active = false;
                    self.silence_run = 0;
                    speech_end = true;
                }
            }
        } else {
            let end_needed = vad_end_frames(&self.config.sensitivity);
            if !self.speech_active && raw_rms > 0.008 {
                self.speech_active = true;
                speech_start = true;
            } else if self.speech_active && raw_rms < 0.005 {
                self.silence_run += 1;
                if self.silence_run >= end_needed {
                    self.speech_active = false;
                    self.silence_run = 0;
                    speech_end = true;
                }
            } else if self.speech_active {
                self.silence_run = 0;
            }
        }
        if self.speech_active {
            self.speech_frames += 1;
        }

        if self.speech_active || voiced {
            let perceived = raw_rms * noise_gain * echo_gain;
            let desired = (0.08 / perceived.max(0.0005)).clamp(0.5, 4.0);
            self.agc_gain = (self.agc_gain * 0.85 + desired * 0.15).clamp(0.5, 4.0);
        } else {
            self.agc_gain = (self.agc_gain * 0.98).clamp(0.5, 4.0);
        }

        let gain = self.agc_gain * noise_gain * echo_gain;
        let processed: Vec<f32> = frame
            .iter()
            .map(|sample| {
                let value = if sample.is_finite() { *sample } else { 0.0 };
                (value * gain).clamp(-1.0, 1.0)
            })
            .collect();
        self.ring.push(&processed);

        let speech_ratio = if self.total_frames > 0 {
            round_to(self.speech_frames as f32 / self.total_frames as f32, 3)
        } else {
            0.0
        };

        FrameReport {
            rms: round_to(raw_rms, 4),
            db: rms_to_db(raw_rms),
            noise_floor_db: rms_to_db(self.noise_floor),
            snr_db: round_to(rms_to_db(raw_rms) - rms_to_db(self.noise_floor), 1),
            gain: round_to(gain, 2),
            suppression_db: round_to(-20.0 * (noise_gain * echo_gain).max(0.0001).log10(), 1),
            echo_suppressed,
            vad_active: self.speech_active,
            speech_detected: voiced || self.speech_active,
            speech_start,
            speech_end,
            speech_ratio,
            buffered_samples: self.ring.len(),
            buffered_ms: (self.ring.len() as u64 * 1000 / self.config.sample_rate.max(1) as u64)
                as u32,
            waveform: waveform_bars(&processed),
        }
    }
}

// ── PCM transport helpers ───────────────────────────────────────────────────

/// Decode little-endian signed 16-bit PCM from base64.
pub fn decode_pcm16_base64(encoded: &str) -> Result<Vec<f32>, String> {
    if encoded.len() > MAX_PCM_TRANSPORT_BYTES / 3 * 4 + 8 {
        return Err("The audio payload is too large for local transcription.".to_string());
    }
    let bytes = BASE64
        .decode(encoded)
        .map_err(|err| format!("The audio payload could not be decoded: {err}"))?;
    if bytes.len() > MAX_PCM_TRANSPORT_BYTES {
        return Err("The audio payload is too large for local transcription.".to_string());
    }
    let mut samples = Vec::with_capacity(bytes.len() / 2);
    for pair in bytes.chunks_exact(2) {
        let value = i16::from_le_bytes([pair[0], pair[1]]);
        samples.push(if value < 0 {
            value as f32 / 32768.0
        } else {
            value as f32 / 32767.0
        });
    }
    Ok(samples)
}

/// Linear resampling used before handing audio to the 16 kHz acoustic model.
pub fn resample_linear(samples: &[f32], from_rate: u32, to_rate: u32) -> Vec<f32> {
    if samples.is_empty() {
        return Vec::new();
    }
    if from_rate == 0 || to_rate == 0 || from_rate == to_rate {
        return samples.to_vec();
    }
    let output_len =
        ((samples.len() as f64 * to_rate as f64 / from_rate as f64).round() as usize).max(1);
    let step = from_rate as f64 / to_rate as f64;
    let mut output = Vec::with_capacity(output_len);
    for index in 0..output_len {
        let position = index as f64 * step;
        let left = position.floor() as usize;
        let frac = (position - left as f64) as f32;
        let a = samples[left.min(samples.len() - 1)];
        let b = samples[(left + 1).min(samples.len() - 1)];
        output.push(a + (b - a) * frac);
    }
    output
}

/// Encode mono float samples as a 16-bit PCM WAV buffer (test helper; the
/// embedded engine consumes PCM samples directly without staging a WAV file).
#[cfg(test)]
pub fn encode_wav(samples: &[f32], sample_rate: u32) -> Vec<u8> {
    let data_len = samples.len() * 2;
    let mut out = Vec::with_capacity(44 + data_len);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_len as u32).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM
    out.extend_from_slice(&1u16.to_le_bytes()); // mono
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&(sample_rate * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&(data_len as u32).to_le_bytes());
    for sample in samples {
        let clamped = sample.clamp(-1.0, 1.0);
        let value = if clamped < 0.0 {
            (clamped * 32768.0) as i16
        } else {
            (clamped * 32767.0) as i16
        };
        out.extend_from_slice(&value.to_le_bytes());
    }
    out
}

// ── Encrypted temporary audio cache ─────────────────────────────────────────

fn sanitize_cache_id(input: &str) -> String {
    let cleaned: String = input
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || *ch == '-' || *ch == '_')
        .take(48)
        .collect();
    if cleaned.is_empty() {
        format!("utterance-{}", now_ms())
    } else {
        cleaned
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

/// HMAC-SHA256 (RFC 2104), computed with the sha2 crate already used for the
/// migration/digest checks. Domain-separates authentication from the raw hash.
fn hmac_sha256(key: &[u8], parts: &[&[u8]]) -> [u8; 32] {
    let mut key_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = Sha256::digest(key);
        key_block[..32].copy_from_slice(&hashed);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }
    let mut inner = Sha256::new();
    let mut outer = Sha256::new();
    let ipad: Vec<u8> = key_block.iter().map(|byte| byte ^ 0x36).collect();
    let opad: Vec<u8> = key_block.iter().map(|byte| byte ^ 0x5c).collect();
    inner.update(&ipad);
    for part in parts {
        inner.update(part);
    }
    let inner_hash = inner.finalize();
    outer.update(&opad);
    outer.update(inner_hash);
    let out = outer.finalize();
    let mut tag = [0u8; 32];
    tag.copy_from_slice(&out);
    tag
}

fn tags_equal(left: &[u8; 32], right: &[u8]) -> bool {
    if right.len() != 32 {
        return false;
    }
    let mut difference = 0u8;
    for (a, b) in left.iter().zip(right.iter()) {
        difference |= a ^ b;
    }
    difference == 0
}

/// Encrypt with XChaCha20 and authenticate the file with HMAC-SHA256
/// (encrypt-then-MAC). A raw SHA-256(key || data) tag would be length-extendable.
pub fn encrypt_audio(key: &[u8; 32], plaintext: &[u8]) -> Result<Vec<u8>, String> {
    let mut nonce = [0u8; 24];
    getrandom::fill(&mut nonce).map_err(|err| format!("No local entropy available: {err}"))?;
    let mut cipher = XChaCha20::new(key.into(), (&nonce).into());
    let mut ciphertext = plaintext.to_vec();
    cipher.apply_keystream(&mut ciphertext);
    let tag = hmac_sha256(key, &[CACHE_MAGIC, &nonce, &ciphertext]);

    let mut output = Vec::with_capacity(CACHE_MAGIC.len() + nonce.len() + ciphertext.len() + 32);
    output.extend_from_slice(CACHE_MAGIC);
    output.extend_from_slice(&nonce);
    output.extend_from_slice(&ciphertext);
    output.extend_from_slice(&tag);
    Ok(output)
}

/// Verify and decrypt a cached audio payload. The HMAC is checked in constant
/// time before any plaintext is returned.
pub fn decrypt_audio(key: &[u8; 32], payload: &[u8]) -> Result<Vec<u8>, String> {
    if payload.len() < CACHE_MAGIC.len() + 24 + 32 || &payload[..5] != CACHE_MAGIC {
        return Err("The cached audio file is not a DeepWork encrypted payload.".to_string());
    }
    let nonce_start = 5;
    let cipher_start = nonce_start + 24;
    let cipher_end = payload.len() - 32;
    let mut nonce = [0u8; 24];
    nonce.copy_from_slice(&payload[nonce_start..cipher_start]);
    let ciphertext = &payload[cipher_start..cipher_end];
    let tag = &payload[cipher_end..];

    let expected = hmac_sha256(key, &[CACHE_MAGIC, &nonce, ciphertext]);
    if !tags_equal(&expected, tag) {
        return Err("The cached audio file failed its integrity check.".to_string());
    }

    let mut cipher = XChaCha20::new(key.into(), (&nonce).into());
    let mut plaintext = ciphertext.to_vec();
    cipher.apply_keystream(&mut plaintext);
    Ok(plaintext)
}

fn load_or_create_cache_key(path: &Path) -> Result<[u8; 32], String> {
    if path.exists() {
        let mut file =
            File::open(path).map_err(|err| format!("Cannot open the voice cache key: {err}"))?;
        let mut key = [0u8; 32];
        file.read_exact(&mut key)
            .map_err(|err| format!("The voice cache key is unreadable: {err}"))?;
        return Ok(key);
    }
    let mut key = [0u8; 32];
    getrandom::fill(&mut key).map_err(|err| format!("No local entropy available: {err}"))?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("Cannot create the voice cache folder: {err}"))?;
    }
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(path)
        .map_err(|err| format!("Cannot create the voice cache key: {err}"))?;
    file.write_all(&key)
        .map_err(|err| format!("Cannot write the voice cache key: {err}"))?;
    Ok(key)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub files: u32,
    pub bytes: u64,
    pub encrypted: bool,
    pub algorithm: String,
    pub ttl_secs: u64,
}

fn cache_audio_dir(cache_dir: &Path) -> PathBuf {
    cache_dir.join("audio")
}

fn file_age_secs(path: &Path) -> u64 {
    fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|modified| SystemTime::now().duration_since(modified).ok())
        .map(|age| age.as_secs())
        .unwrap_or(0)
}

fn prune_cache(dir: &Path, ttl_secs: u64) -> Result<(), String> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Ok(());
    };
    let mut kept: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(meta) => meta,
            Err(_) => continue,
        };
        if file_age_secs(&path) > ttl_secs {
            let _ = fs::remove_file(&path);
            continue;
        }
        kept.push((path, meta.len(), meta.modified().unwrap_or(UNIX_EPOCH)));
    }
    kept.sort_by_key(|(_, _, modified)| *modified);
    let mut total: u64 = kept.iter().map(|(_, size, _)| *size).sum();
    for (path, size, _) in kept {
        if total <= MAX_CACHE_BYTES {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(size);
        }
    }
    Ok(())
}

fn cache_stats(dir: &Path, ttl_secs: u64) -> CacheStats {
    let mut files = 0u32;
    let mut bytes = 0u64;
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    files += 1;
                    bytes += meta.len();
                }
            }
        }
    }
    CacheStats {
        files,
        bytes,
        encrypted: true,
        algorithm: "XChaCha20 + HMAC-SHA256".to_string(),
        ttl_secs,
    }
}

fn write_encrypted_cache(
    cache_dir: &Path,
    key: &[u8; 32],
    id: &str,
    plaintext: &[u8],
    ttl_secs: u64,
) -> Result<CacheStats, String> {
    let dir = cache_audio_dir(cache_dir);
    fs::create_dir_all(&dir)
        .map_err(|err| format!("Cannot create the audio cache folder: {err}"))?;
    prune_cache(&dir, ttl_secs)?;
    let payload = encrypt_audio(key, plaintext)?;
    let path = dir.join(format!("{}.dwv", sanitize_cache_id(id)));
    fs::write(&path, payload).map_err(|err| format!("Cannot write the audio cache file: {err}"))?;
    prune_cache(&dir, ttl_secs)?;
    Ok(cache_stats(&dir, ttl_secs))
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelCacheInfo {
    pub bytes: u64,
    pub encrypted: bool,
    pub algorithm: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceVocabularyPayload {
    pub vocabulary_json: String,
}

fn vocabulary_cache_path(cache_dir: &Path) -> PathBuf {
    cache_dir.join("vocabulary").join("vocabulary.dwv")
}

/// Encrypt the custom vocabulary model cache (JSON tokens/weights/variants) at
/// rest beside the audio cache, using the same device-local key.
pub fn write_encrypted_vocabulary(
    cache_dir: &Path,
    key: &[u8; 32],
    vocabulary_json: &str,
) -> Result<ModelCacheInfo, String> {
    let dir = cache_dir.join("vocabulary");
    fs::create_dir_all(&dir)
        .map_err(|err| format!("Cannot create the vocabulary cache folder: {err}"))?;
    let payload = encrypt_audio(key, vocabulary_json.as_bytes())?;
    fs::write(vocabulary_cache_path(cache_dir), &payload)
        .map_err(|err| format!("Cannot write the encrypted vocabulary cache: {err}"))?;
    Ok(ModelCacheInfo {
        bytes: payload.len() as u64,
        encrypted: true,
        algorithm: "XChaCha20 + HMAC-SHA256".to_string(),
    })
}

/// Read and decrypt the custom vocabulary model cache, if one exists.
pub fn read_encrypted_vocabulary(
    cache_dir: &Path,
    key: &[u8; 32],
) -> Result<Option<String>, String> {
    let path = vocabulary_cache_path(cache_dir);
    if !path.is_file() {
        return Ok(None);
    }
    let payload = fs::read(&path)
        .map_err(|err| format!("Cannot read the encrypted vocabulary cache: {err}"))?;
    let plaintext = decrypt_audio(key, &payload)?;
    String::from_utf8(plaintext)
        .map(Some)
        .map_err(|_| "The vocabulary cache did not contain valid text.".to_string())
}

// ── Embedded Whisper.cpp engine and local model discovery ───────────────────

#[derive(Clone, Debug)]
struct VoiceDirs {
    models: PathBuf,
    cache: PathBuf,
}

fn voice_dirs(app: &AppHandle) -> Result<VoiceDirs, String> {
    let root = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("Cannot locate DeepWork's local data folder: {err}"))?
        .join("voice");
    let dirs = VoiceDirs {
        models: root.join("models"),
        cache: root.join("cache"),
    };
    for dir in [&dirs.models, &dirs.cache] {
        let _ = fs::create_dir_all(dir);
    }
    Ok(dirs)
}

/// Folders that may contain the GGML model shipped inside the installer.
/// In debug builds the source-tree resources folder is also searched so
/// `tauri dev` works before a bundle has been assembled.
fn bundled_models_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        dirs.push(resource_dir.join("voice").join("models"));
    }
    #[cfg(debug_assertions)]
    {
        let dev_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("voice")
            .join("models");
        if !dirs.contains(&dev_dir) {
            dirs.push(dev_dir);
        }
    }
    dirs
}

fn model_rank(name: &str) -> u8 {
    let lower = name.to_ascii_lowercase();
    if lower.contains("q5_1")
        || lower.contains("q5_0")
        || lower.contains("int8")
        || lower.contains("q8_0")
    {
        0
    } else if lower.contains("q4") || lower.contains("tiny") {
        1
    } else if lower.contains("base") || lower.contains("small") {
        2
    } else {
        3
    }
}

fn find_local_model(models_dir: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(models_dir).ok()?;
    let mut models: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.is_file()
                && path
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .map(|ext| ext.eq_ignore_ascii_case("bin"))
                    .unwrap_or(false)
        })
        .collect();
    models.sort_by(|a, b| {
        let a_name = a.file_name().and_then(|name| name.to_str()).unwrap_or("");
        let b_name = b.file_name().and_then(|name| name.to_str()).unwrap_or("");
        model_rank(a_name).cmp(&model_rank(b_name)).then_with(|| {
            a_name
                .to_ascii_lowercase()
                .cmp(&b_name.to_ascii_lowercase())
        })
    });
    models.into_iter().next()
}

fn find_bundled_model(bundled: &[PathBuf]) -> Option<PathBuf> {
    // Prefer the exact model this build ships over whatever else may still be
    // sitting in the resource folder from an earlier in-place upgrade.
    for dir in bundled {
        let shipped = dir.join(BUNDLED_MODEL_FILE);
        if shipped.is_file() {
            return Some(shipped);
        }
    }
    bundled.iter().find_map(|dir| find_local_model(dir))
}

/// Prefer a user-supplied model in the app data folder, then fall back to the
/// bundled model resource. The bool records whether the bundled resource won.
fn find_available_model(dirs: &VoiceDirs, bundled: &[PathBuf]) -> Option<(PathBuf, bool)> {
    if let Some(path) = find_local_model(&dirs.models) {
        return Some((path, false));
    }
    find_bundled_model(bundled).map(|path| (path, true))
}

fn infer_quantization(model_name: &str) -> &'static str {
    let lower = model_name.to_ascii_lowercase();
    if lower.contains("fp16") || lower.contains("f16") {
        "fp16"
    } else if lower.contains("fp32") || lower.contains("f32") {
        "fp32"
    } else {
        "int8"
    }
}

fn model_languages(model_name: &str) -> Vec<String> {
    let lower = model_name.to_ascii_lowercase();
    if lower.contains(".en.") || lower.contains(".en-") || lower.contains("english") {
        vec!["en".to_string()]
    } else {
        PRIMARY_LANGUAGES
            .iter()
            .map(|code| code.to_string())
            .collect()
    }
}

fn target_accelerator() -> &'static str {
    // whisper.cpp is linked into the app with its portable CPU backend so the
    // same build runs on every machine without a GPU driver or CUDA runtime.
    "cpu"
}

fn model_install_steps(dirs: &VoiceDirs) -> Vec<String> {
    vec![
        format!(
            "The embedded Whisper.cpp engine needs a GGML speech model. Reinstall DeepWork to restore {}, or place an INT8 or FP16 GGML model such as {} in {}.",
            BUNDLED_MODEL_FILE,
            BUNDLED_MODEL_FILE,
            dirs.models.display()
        ),
        "Press Refresh status. DeepWork never downloads a model or contacts a server; speech recognition runs inside the app on this machine."
            .to_string(),
    ]
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceStatus {
    pub available: bool,
    pub engine_id: Option<String>,
    pub engine: String,
    pub model_id: Option<String>,
    pub model: Option<String>,
    pub quantization: String,
    pub accelerator: String,
    pub reason: Option<String>,
    pub languages: Vec<String>,
    pub runtime_dir: String,
    pub models_dir: String,
    pub cache_dir: String,
    pub install_steps: Vec<String>,
    pub telemetry: String,
    pub network: String,
}

fn build_status(dirs: &VoiceDirs, bundled: &[PathBuf]) -> VoiceStatus {
    let found = find_available_model(dirs, bundled);
    let model = found.as_ref().map(|(path, _)| path.clone());
    let model_name = model
        .as_ref()
        .and_then(|path| path.file_name())
        .and_then(|name| name.to_str())
        .map(|name| name.to_string());
    let quantization = model_name
        .as_deref()
        .map(infer_quantization)
        .unwrap_or("int8")
        .to_string();
    let accelerator = target_accelerator().to_string();
    let languages = model_name
        .as_deref()
        .map(model_languages)
        .unwrap_or_else(|| {
            PRIMARY_LANGUAGES
                .iter()
                .map(|code| code.to_string())
                .collect()
        });

    let reason = if model.is_none() {
        Some(format!(
            "The embedded Whisper.cpp engine is ready, but no GGML speech model was found. DeepWork will not fall back to a cloud recognizer — reinstall DeepWork to restore {}, or place a local GGML model in {}.",
            BUNDLED_MODEL_FILE,
            dirs.models.display()
        ))
    } else {
        None
    };

    let models_dir = model
        .as_ref()
        .and_then(|path| path.parent())
        .map(|parent| parent.display().to_string())
        .unwrap_or_else(|| dirs.models.display().to_string());

    VoiceStatus {
        available: model.is_some(),
        engine_id: Some("whisper-cpp".to_string()),
        engine: "Whisper.cpp (local)".to_string(),
        model: model_name.clone(),
        model_id: model_name.map(|name| format!("local:{}", name.replace(' ', "-"))),
        quantization,
        accelerator,
        reason,
        languages,
        runtime_dir: "Embedded in DeepWork".to_string(),
        models_dir,
        cache_dir: dirs.cache.display().to_string(),
        install_steps: model_install_steps(dirs),
        telemetry: "disabled".to_string(),
        network: "disabled".to_string(),
    }
}

#[tauri::command]
pub fn voice_cache_vocabulary(
    app: AppHandle,
    state: State<'_, VoiceRuntimeState>,
    payload: VoiceVocabularyPayload,
) -> Result<ModelCacheInfo, String> {
    let dirs = voice_dirs(&app)?;
    let key = state.cache_key(&dirs.cache)?;
    if payload.vocabulary_json.len() > 2 * 1024 * 1024 {
        return Err("The vocabulary payload is too large for the local cache.".to_string());
    }
    write_encrypted_vocabulary(&dirs.cache, &key, &payload.vocabulary_json)
}

#[tauri::command]
pub fn voice_cache_read_vocabulary(
    app: AppHandle,
    state: State<'_, VoiceRuntimeState>,
) -> Result<Option<String>, String> {
    let dirs = voice_dirs(&app)?;
    let key = state.cache_key(&dirs.cache)?;
    read_encrypted_vocabulary(&dirs.cache, &key)
}

// ── Managed runtime state and Tauri commands ────────────────────────────────

struct VoiceSession {
    active: bool,
    owner: Option<String>,
    language: String,
    started_at_ms: u64,
    dsp: DspProcessor,
}

impl Default for VoiceSession {
    fn default() -> Self {
        Self {
            active: false,
            owner: None,
            language: "en".to_string(),
            started_at_ms: 0,
            dsp: DspProcessor::new(DspConfig::default()),
        }
    }
}

/// The loaded whisper.cpp context is kept in memory so consecutive utterances
/// do not re-read the model from disk. Keyed by the model path so an override
/// placed in the app data folder replaces the bundled model on the next call.
struct CachedWhisper {
    model_path: PathBuf,
    context: Arc<WhisperContext>,
}

#[derive(Default)]
pub struct VoiceRuntimeState {
    session: Mutex<VoiceSession>,
    cache_key: Mutex<Option<[u8; 32]>>,
    whisper: Arc<Mutex<Option<CachedWhisper>>>,
    /// Serialises whisper.cpp runs so streaming previews and the final
    /// utterance never fight over the same CPU threads.
    whisper_run: Arc<Mutex<()>>,
    /// Bumped whenever a final transcription arrives, aborting in-flight and
    /// queued streaming previews so the final result is never stuck behind one.
    partial_epoch: Arc<AtomicU64>,
    final_active: Arc<AtomicBool>,
}

/// Clears `final_active` even if the final transcription returns an error.
struct FinalActiveGuard(Arc<AtomicBool>);

impl Drop for FinalActiveGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl VoiceRuntimeState {
    fn cache_key(&self, cache_dir: &Path) -> Result<[u8; 32], String> {
        let mut guard = self
            .cache_key
            .lock()
            .map_err(|_| "The local voice cache lock was poisoned.".to_string())?;
        if let Some(key) = *guard {
            return Ok(key);
        }
        let key = load_or_create_cache_key(&cache_dir.join("cache.key"))?;
        *guard = Some(key);
        Ok(key)
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceStartOptions {
    pub owner: String,
    pub language: String,
    pub sample_rate: Option<u32>,
    pub cache_audio: Option<bool>,
    pub cache_ttl_secs: Option<u64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSessionInfo {
    pub active: bool,
    pub owner: Option<String>,
    pub language: String,
    pub started_at_ms: u64,
    pub cache_audio: bool,
    pub cache_ttl_secs: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum VoiceEvent {
    State { state: String },
    SpeechStart { at_ms: u64 },
    SpeechEnd { at_ms: u64 },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTranscribeRequest {
    pub session_id: Option<String>,
    pub pcm_base64: String,
    pub sample_rate: u32,
    pub language: String,
    pub partial: Option<bool>,
    /// Optional weighted vocabulary prompt for Whisper's initial decoder context.
    #[serde(default)]
    pub prompt: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTranscriptResult {
    pub text: String,
    pub latency_ms: u64,
    pub engine: String,
    pub model: String,
    pub language: String,
    pub audio_ms: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceCachePayload {
    pub id: Option<String>,
    pub audio_base64: String,
    pub sample_rate: u32,
    pub ttl_secs: Option<u64>,
}

impl VoiceSessionInfo {
    fn from(session: &VoiceSession, cache_audio: bool, cache_ttl_secs: u64) -> Self {
        Self {
            active: session.active,
            owner: session.owner.clone(),
            language: session.language.clone(),
            started_at_ms: session.started_at_ms,
            cache_audio,
            cache_ttl_secs,
        }
    }
}

#[tauri::command]
pub fn voice_status(app: AppHandle) -> VoiceStatus {
    match voice_dirs(&app) {
        Ok(dirs) => build_status(&dirs, &bundled_models_dirs(&app)),
        Err(reason) => VoiceStatus {
            available: false,
            engine_id: Some("whisper-cpp".to_string()),
            engine: "Whisper.cpp (local)".to_string(),
            model_id: None,
            model: None,
            quantization: "int8".to_string(),
            accelerator: target_accelerator().to_string(),
            reason: Some(reason),
            languages: PRIMARY_LANGUAGES
                .iter()
                .map(|code| code.to_string())
                .collect(),
            runtime_dir: "Embedded in DeepWork".to_string(),
            models_dir: String::new(),
            cache_dir: String::new(),
            install_steps: Vec::new(),
            telemetry: "disabled".to_string(),
            network: "disabled".to_string(),
        },
    }
}

#[tauri::command]
pub fn voice_start(
    app: AppHandle,
    state: State<'_, VoiceRuntimeState>,
    options: VoiceStartOptions,
) -> Result<VoiceSessionInfo, String> {
    let mut session = state
        .session
        .lock()
        .map_err(|_| "The local voice session lock was poisoned.".to_string())?;
    let sample_rate = options
        .sample_rate
        .unwrap_or(TARGET_SAMPLE_RATE)
        .clamp(8_000, 96_000);
    session.active = true;
    session.owner = Some(options.owner);
    session.language = options.language;
    session.started_at_ms = now_ms();
    session.dsp = DspProcessor::new(DspConfig {
        sample_rate,
        ..DspConfig::default()
    });
    let info = VoiceSessionInfo::from(
        &session,
        options.cache_audio.unwrap_or(false),
        options
            .cache_ttl_secs
            .unwrap_or(DEFAULT_CACHE_TTL_SECS)
            .clamp(MIN_CACHE_TTL_SECS, MAX_CACHE_TTL_SECS),
    );
    drop(session);
    // Warm the model on a background thread while the microphone starts so the
    // first utterance does not also pay the model-load cost.
    if let Ok(dirs) = voice_dirs(&app) {
        let bundled = bundled_models_dirs(&app);
        if let Some((model, _)) = find_available_model(&dirs, &bundled) {
            let cache = state.whisper.clone();
            std::thread::spawn(move || {
                let _ = ensure_whisper_context(&cache, &model);
            });
        }
    }
    let _ = app.emit(
        VOICE_EVENT,
        VoiceEvent::State {
            state: "listening".into(),
        },
    );
    Ok(info)
}

#[tauri::command]
pub fn voice_stop(
    app: AppHandle,
    state: State<'_, VoiceRuntimeState>,
) -> Result<VoiceSessionInfo, String> {
    let mut session = state
        .session
        .lock()
        .map_err(|_| "The local voice session lock was poisoned.".to_string())?;
    let info = VoiceSessionInfo::from(&session, false, DEFAULT_CACHE_TTL_SECS);
    session.active = false;
    session.owner = None;
    drop(session);
    let _ = app.emit(
        VOICE_EVENT,
        VoiceEvent::State {
            state: "idle".into(),
        },
    );
    Ok(info)
}

#[tauri::command]
pub fn voice_audio_chunk(
    app: AppHandle,
    state: State<'_, VoiceRuntimeState>,
    samples: Vec<f32>,
    sample_rate: u32,
) -> Result<FrameReport, String> {
    if samples.len() > MAX_AUDIO_CHUNK_SAMPLES {
        return Err("The audio frame is too large for the local pipeline.".to_string());
    }
    if !(8_000..=192_000).contains(&sample_rate) {
        return Err("The audio sample rate is outside the supported range.".to_string());
    }
    let mut session = state
        .session
        .lock()
        .map_err(|_| "The local voice session lock was poisoned.".to_string())?;
    let resampled = if sample_rate == session.dsp.config.sample_rate {
        samples
    } else {
        resample_linear(&samples, sample_rate, session.dsp.config.sample_rate)
    };
    let report = session.dsp.process_frame(&resampled, 0.0);
    if report.speech_start {
        let _ = app.emit(VOICE_EVENT, VoiceEvent::SpeechStart { at_ms: now_ms() });
    }
    if report.speech_end {
        let _ = app.emit(VOICE_EVENT, VoiceEvent::SpeechEnd { at_ms: now_ms() });
    }
    Ok(report)
}

fn collapse_whitespace(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

const SPEECH_WINDOW_SAMPLES: usize = 320; // 20 ms at 16 kHz
const SPEECH_GATE_RMS: f32 = 0.0035;
const SPEECH_TRIM_FLOOR_RMS: f32 = 0.0025;
const SPEECH_TRIM_RATIO: f32 = 0.12;
const SPEECH_PAD_SAMPLES: usize = 2_400; // 150 ms at 16 kHz
const MIN_SPEECH_SAMPLES: usize = 2_400; // 150 ms at 16 kHz

/// Remove DC offset, trim leading/trailing silence, reject clips with no
/// speech-level energy, and peak-normalise. Returning `None` means the clip is
/// silence or background hiss and must not reach Whisper, which is where
/// "[Music]" and phantom sentences come from.
fn prepare_audio_for_whisper(samples: &[f32]) -> Option<Vec<f32>> {
    if samples.len() < SPEECH_WINDOW_SAMPLES * 2 {
        return None;
    }
    let cleaned: Vec<f32> = samples
        .iter()
        .map(|sample| if sample.is_finite() { *sample } else { 0.0 })
        .collect();
    let mut windows = Vec::with_capacity(cleaned.len() / SPEECH_WINDOW_SAMPLES);
    for window in cleaned.chunks(SPEECH_WINDOW_SAMPLES) {
        if window.len() < SPEECH_WINDOW_SAMPLES {
            break;
        }
        let sum = window.iter().map(|sample| sample * sample).sum::<f32>();
        windows.push((sum / window.len() as f32).sqrt());
    }
    let peak_window = windows.iter().copied().fold(0.0f32, f32::max);
    if peak_window < SPEECH_GATE_RMS {
        return None;
    }
    let threshold = (peak_window * SPEECH_TRIM_RATIO).max(SPEECH_TRIM_FLOOR_RMS);
    let first = windows.iter().position(|rms| *rms >= threshold)?;
    let last = windows.iter().rposition(|rms| *rms >= threshold)?;
    // Steady fan noise, hum and pure tones have a nearly flat RMS envelope.
    // Spoken words rise and fall across syllables; reject clips that do not.
    let region = &windows[first..=last];
    let region_mean = region.iter().sum::<f32>() / region.len() as f32;
    if region_mean <= 0.0001 {
        return None;
    }
    let variance = region
        .iter()
        .map(|rms| (rms - region_mean).powi(2))
        .sum::<f32>()
        / region.len() as f32;
    if variance.sqrt() / region_mean < 0.20 {
        return None;
    }
    let start = first
        .saturating_mul(SPEECH_WINDOW_SAMPLES)
        .saturating_sub(SPEECH_PAD_SAMPLES);
    let end = ((last + 1) * SPEECH_WINDOW_SAMPLES + SPEECH_PAD_SAMPLES).min(cleaned.len());
    if end <= start {
        return None;
    }
    let active_windows = windows[first..=last]
        .iter()
        .filter(|rms| **rms >= threshold)
        .count();
    if active_windows < 6 {
        return None;
    }
    let speech = &cleaned[start..end];
    if speech.len() < MIN_SPEECH_SAMPLES {
        return None;
    }
    // Remove any DC offset from the speech region before measuring its peak.
    let mean = speech.iter().sum::<f32>() / speech.len() as f32;
    let peak = speech
        .iter()
        .map(|sample| (sample - mean).abs())
        .fold(0.0f32, f32::max);
    if peak < 0.001 {
        return None;
    }
    let gain = if peak < 0.9 { 0.9 / peak } else { 1.0 };
    Some(
        speech
            .iter()
            .map(|sample| ((sample - mean) * gain).clamp(-1.0, 1.0))
            .collect(),
    )
}

fn is_non_speech_annotation(inner: &str) -> bool {
    let normalized = inner
        .chars()
        .map(|ch| if ch == '_' || ch == '-' { ' ' } else { ch })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase();
    matches!(
        normalized.as_str(),
        "music"
            | "blank audio"
            | "silence"
            | "silent"
            | "noise"
            | "background noise"
            | "no speech"
            | "applause"
            | "laughter"
            | "laughs"
            | "laughing"
            | "cough"
            | "coughing"
            | "sigh"
            | "sighs"
            | "inaudible"
            | "static"
            | "beep"
            | "beeping"
            | "ringing"
            | "chuckles"
            | "chuckling"
            | "giggles"
            | "giggling"
            | "groans"
            | "groaning"
            | "crying"
            | "sobbing"
            | "breathing"
            | "snoring"
            | "foreign language"
            | "speaking foreign language"
    )
}

/// Drop bracketed sound captions such as `[Music]`, `[BLANK_AUDIO]` or `(music)`
/// so Whisper's silence hallucinations never reach the transcript.
fn clean_transcript(text: &str) -> String {
    let mut output = String::with_capacity(text.len());
    let mut annotation = String::new();
    let mut closing: Option<char> = None;
    for ch in text.chars() {
        if let Some(close) = closing {
            if ch == close {
                if !is_non_speech_annotation(&annotation) {
                    output.push(if close == ']' { '[' } else { '(' });
                    output.push_str(&annotation);
                    output.push(close);
                }
                annotation.clear();
                closing = None;
            } else {
                annotation.push(ch);
            }
            continue;
        }
        if ch == '[' {
            closing = Some(']');
            annotation.clear();
            continue;
        }
        if ch == '(' {
            closing = Some(')');
            annotation.clear();
            continue;
        }
        if "♪♫♬♩".contains(ch) {
            continue;
        }
        output.push(ch);
    }
    if let Some(close) = closing {
        output.push(if close == ']' { '[' } else { '(' });
        output.push_str(&annotation);
    }
    let collapsed = collapse_whitespace(&output);
    if collapsed.chars().any(|ch| ch.is_alphanumeric()) {
        collapsed
    } else {
        String::new()
    }
}

/// Return the cached in-process whisper.cpp context for `model`, loading it on
/// first use. The file is opened read-only and never executed or uploaded.
fn ensure_whisper_context(
    cache: &Arc<Mutex<Option<CachedWhisper>>>,
    model: &Path,
) -> Result<Arc<WhisperContext>, String> {
    static LOGGING_HOOKS: Once = Once::new();
    LOGGING_HOOKS.call_once(whisper_rs::install_logging_hooks);
    let mut guard = cache
        .lock()
        .map_err(|_| "The local speech engine lock was poisoned.".to_string())?;
    if let Some(cached) = guard.as_ref() {
        if cached.model_path == model {
            return Ok(cached.context.clone());
        }
    }
    let context = WhisperContext::new_with_params(model, WhisperContextParameters::default())
        .map_err(|err| {
            format!(
                "The embedded Whisper.cpp engine could not load {}: {err}",
                model.display()
            )
        })?;
    let context = Arc::new(context);
    *guard = Some(CachedWhisper {
        model_path: model.to_path_buf(),
        context: context.clone(),
    });
    Ok(context)
}

const MAX_PROMPT_CHARS: usize = 400;

/// Normalise a vocabulary bias prompt before it reaches whisper.cpp.
fn sanitize_prompt(prompt: Option<&str>) -> Option<String> {
    let source = prompt?;
    let cleaned: String = source
        .chars()
        .map(|ch| if ch == '\0' { ' ' } else { ch })
        .take(MAX_PROMPT_CHARS)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn run_whisper(
    context: &WhisperContext,
    samples: &[f32],
    language: &str,
    initial_prompt: Option<&str>,
    cancel: Option<(Arc<AtomicU64>, u64)>,
) -> Result<String, String> {
    let mut state = context
        .create_state()
        .map_err(|err| format!("The embedded Whisper.cpp engine could not start: {err}"))?;
    let requested = language.trim();
    let language = if requested.is_empty() {
        "auto"
    } else {
        requested
    };
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_language(Some(language));
    params.set_translate(false);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    params.set_no_context(true);
    if let Some(prompt) = initial_prompt {
        params.set_initial_prompt(prompt);
    }
    // Whisper otherwise emits captions like "[Music]" or "[BLANK_AUDIO]" for
    // noise and empty audio; suppress non-speech tokens at the decoder.
    params.set_suppress_blank(true);
    params.set_suppress_nst(true);
    if let Some((epoch, expected)) = cancel {
        params.set_abort_callback_safe(move || epoch.load(Ordering::Relaxed) != expected);
    }
    // Use physical-core count where possible: available_parallelism reports
    // logical CPUs, and oversubscribing all hyperthreads slowed Whisper down
    // sharply (12 logical threads was ~25x slower than 6 on a 6c/12t laptop).
    let logical = std::thread::available_parallelism()
        .map(|count| count.get())
        .unwrap_or(4);
    let threads = if logical >= 8 {
        (logical / 2).min(8)
    } else {
        logical.min(8)
    }
    .max(1) as i32;
    params.set_n_threads(threads);
    // Whisper's encoder always runs over a 30-second window by default. The
    // trimmed dictation clip is much shorter, so size the audio context to the
    // clip (20 ms per encoder position) plus a small margin. This cuts latency
    // without touching the language model or the text.
    let needed_ctx = samples.len().div_ceil(320) as i32 + 64;
    let audio_ctx = (((needed_ctx + 63) / 64) * 64).clamp(256, 1500);
    params.set_audio_ctx(audio_ctx);
    state
        .full(params, samples)
        .map_err(|err| format!("Local speech recognition failed: {err}"))?;

    let mut text = String::new();
    for segment in state.as_iter() {
        // Segments the model itself marks as non-speech are usually phantom
        // sentences on background noise.
        if segment.no_speech_probability() > 0.85 {
            continue;
        }
        let piece = segment
            .to_str_lossy()
            .map_err(|err| format!("Local speech recognition returned unreadable text: {err}"))?;
        text.push_str(&piece);
    }
    Ok(clean_transcript(&collapse_whitespace(&text)))
}

fn transcript_result(
    text: String,
    started: std::time::Instant,
    model: &Path,
    language: String,
    audio_ms: u32,
) -> VoiceTranscriptResult {
    let model_name = model
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("local-model")
        .to_string();
    VoiceTranscriptResult {
        text,
        latency_ms: started.elapsed().as_millis() as u64,
        engine: "Whisper.cpp (local)".to_string(),
        model: model_name,
        language,
        audio_ms,
    }
}

/// Rejects an unsupported sample rate or an overlong clip before decoding into
/// Whisper's buffers. `sample_count` is the decoded source sample count.
fn validate_transcription_audio(sample_rate: u32, sample_count: usize) -> Result<(), String> {
    if !(MIN_TRANSCRIPTION_SAMPLE_RATE..=MAX_TRANSCRIPTION_SAMPLE_RATE).contains(&sample_rate) {
        return Err(format!(
            "The audio sample rate {sample_rate} Hz is outside the supported range \
             ({MIN_TRANSCRIPTION_SAMPLE_RATE}-{MAX_TRANSCRIPTION_SAMPLE_RATE} Hz)."
        ));
    }
    let max_samples = u64::from(sample_rate) * MAX_TRANSCRIPTION_SECONDS;
    if sample_count as u64 > max_samples {
        return Err(format!(
            "The audio clip is too long for local transcription (limit: {MAX_TRANSCRIPTION_SECONDS} seconds)."
        ));
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn transcribe_blocking(
    whisper_cache: Arc<Mutex<Option<CachedWhisper>>>,
    run_lock: Arc<Mutex<()>>,
    partial_epoch: Arc<AtomicU64>,
    final_active: Arc<AtomicBool>,
    request_epoch: u64,
    is_partial: bool,
    model: PathBuf,
    request: VoiceTranscribeRequest,
) -> Result<VoiceTranscriptResult, String> {
    let started = std::time::Instant::now();
    let decoded = decode_pcm16_base64(&request.pcm_base64)?;
    if decoded.is_empty() {
        return Err("The audio payload was empty.".to_string());
    }
    validate_transcription_audio(request.sample_rate, decoded.len())?;
    let samples = resample_linear(&decoded, request.sample_rate, TARGET_SAMPLE_RATE);
    let language = if request.language.trim().is_empty() {
        "auto".to_string()
    } else {
        request.language.trim().to_string()
    };
    // `session_id` is part of the frontend contract; the engine needs only the
    // audio and language.
    let _ = &request.session_id;

    let Some(samples) = prepare_audio_for_whisper(&samples) else {
        return Ok(transcript_result(
            String::new(),
            started,
            &model,
            language,
            0,
        ));
    };
    let audio_ms = (samples.len() as u64 * 1000 / TARGET_SAMPLE_RATE as u64) as u32;

    let _run_guard = run_lock
        .lock()
        .map_err(|_| "The local speech engine lock was poisoned.".to_string())?;
    if is_partial
        && (final_active.load(Ordering::SeqCst)
            || partial_epoch.load(Ordering::SeqCst) != request_epoch)
    {
        return Ok(transcript_result(
            String::new(),
            started,
            &model,
            language,
            audio_ms,
        ));
    }

    let prompt = sanitize_prompt(request.prompt.as_deref());
    let context = ensure_whisper_context(&whisper_cache, &model)?;
    let cancel = if is_partial {
        Some((partial_epoch.clone(), request_epoch))
    } else {
        None
    };
    let text = match run_whisper(&context, &samples, &language, prompt.as_deref(), cancel) {
        Ok(text) => text,
        Err(_) if is_partial && partial_epoch.load(Ordering::SeqCst) != request_epoch => {
            // A final request aborted this streaming preview; the UI only wants
            // the final result.
            return Ok(transcript_result(
                String::new(),
                started,
                &model,
                language,
                audio_ms,
            ));
        }
        Err(err) => return Err(err),
    };
    Ok(transcript_result(text, started, &model, language, audio_ms))
}

#[tauri::command]
pub async fn voice_transcribe(
    app: AppHandle,
    state: State<'_, VoiceRuntimeState>,
    request: VoiceTranscribeRequest,
) -> Result<VoiceTranscriptResult, String> {
    let dirs = voice_dirs(&app)?;
    let bundled = bundled_models_dirs(&app);
    let (model, _) = find_available_model(&dirs, &bundled).ok_or_else(|| {
        format!(
            "No GGML speech model is installed. The embedded Whisper.cpp engine needs {} in DeepWork's voice resources or a local model in {}. Nothing was sent anywhere.",
            BUNDLED_MODEL_FILE,
            dirs.models.display()
        )
    })?;
    let is_partial = request.partial.unwrap_or(false);
    let whisper_cache = state.whisper.clone();
    let run_lock = state.whisper_run.clone();
    let partial_epoch = state.partial_epoch.clone();
    let final_active = state.final_active.clone();
    let request_epoch = if is_partial {
        partial_epoch.load(Ordering::SeqCst)
    } else {
        // Signal any running streaming preview to stop, and keep new previews
        // out until this final transcription has finished.
        final_active.store(true, Ordering::SeqCst);
        partial_epoch.fetch_add(1, Ordering::SeqCst) + 1
    };
    let _ = state.session.lock().map(|session| session.language.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let _final_guard = if is_partial {
            None
        } else {
            Some(FinalActiveGuard(final_active.clone()))
        };
        transcribe_blocking(
            whisper_cache,
            run_lock,
            partial_epoch,
            final_active,
            request_epoch,
            is_partial,
            model,
            request,
        )
    })
    .await
    .map_err(|err| format!("The local transcription worker did not finish: {err}"))?
}

#[tauri::command]
pub fn voice_cache_audio(
    app: AppHandle,
    state: State<'_, VoiceRuntimeState>,
    payload: VoiceCachePayload,
) -> Result<CacheStats, String> {
    if payload.audio_base64.len() > MAX_CACHE_AUDIO_BASE64_CHARS {
        return Err("The audio payload is too large for the local cache.".to_string());
    }
    let dirs = voice_dirs(&app)?;
    let key = state.cache_key(&dirs.cache)?;
    let plaintext = BASE64
        .decode(payload.audio_base64.as_bytes())
        .map_err(|err| format!("The audio payload could not be decoded: {err}"))?;
    if plaintext.is_empty() {
        return Err("There is no audio to cache.".to_string());
    }
    if plaintext.len() > MAX_CACHE_AUDIO_BYTES {
        return Err("The audio payload is too large for the local cache.".to_string());
    }
    let ttl = payload
        .ttl_secs
        .unwrap_or(DEFAULT_CACHE_TTL_SECS)
        .clamp(MIN_CACHE_TTL_SECS, MAX_CACHE_TTL_SECS);
    let id = payload.id.unwrap_or_else(|| "utterance".to_string());
    let _ = payload.sample_rate;
    write_encrypted_cache(&dirs.cache, &key, &id, &plaintext, ttl)
}

#[tauri::command]
pub fn voice_cache_read_audio(
    app: AppHandle,
    state: State<'_, VoiceRuntimeState>,
    id: String,
) -> Result<String, String> {
    let dirs = voice_dirs(&app)?;
    let key = state.cache_key(&dirs.cache)?;
    let path = cache_audio_dir(&dirs.cache).join(format!("{}.dwv", sanitize_cache_id(&id)));
    let size = fs::metadata(&path)
        .map_err(|err| format!("The cached audio payload could not be read: {err}"))?
        .len();
    if size > (MAX_CACHE_AUDIO_BYTES + 1024) as u64 {
        return Err("The cached audio payload is larger than the supported limit.".to_string());
    }
    let payload = fs::read(&path)
        .map_err(|err| format!("The cached audio payload could not be read: {err}"))?;
    let plaintext = decrypt_audio(&key, &payload)?;
    Ok(BASE64.encode(plaintext))
}

#[tauri::command]
pub fn voice_cache_clear(
    app: AppHandle,
    state: State<'_, VoiceRuntimeState>,
) -> Result<CacheStats, String> {
    let dirs = voice_dirs(&app)?;

    // Make sure a cache key exists before reporting stats, matching the other
    // cache commands so the first call never looks unencrypted.
    let _ = state.cache_key(&dirs.cache)?;
    let dir = cache_audio_dir(&dirs.cache);
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            if entry.path().is_file() {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
    Ok(cache_stats(&dir, DEFAULT_CACHE_TTL_SECS))
}

#[tauri::command]
pub fn voice_cache_stats(
    app: AppHandle,
    state: State<'_, VoiceRuntimeState>,
    ttl_secs: Option<u64>,
) -> Result<CacheStats, String> {
    let dirs = voice_dirs(&app)?;
    let _ = state.cache_key(&dirs.cache)?;
    let ttl = ttl_secs
        .unwrap_or(DEFAULT_CACHE_TTL_SECS)
        .clamp(MIN_CACHE_TTL_SECS, MAX_CACHE_TTL_SECS);
    let dir = cache_audio_dir(&dirs.cache);
    let _ = fs::create_dir_all(&dir);
    prune_cache(&dir, ttl)?;
    Ok(cache_stats(&dir, ttl))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_buffer_overwrites_oldest_samples_without_growing() {
        let mut ring = RingBuffer::new(4);
        ring.push(&[1.0, 2.0, 3.0]);
        assert_eq!(ring.snapshot(), vec![1.0, 2.0, 3.0]);
        ring.push(&[4.0, 5.0, 6.0]);
        assert_eq!(ring.len(), 4);
        assert_eq!(ring.overwritten(), 2);
        assert_eq!(ring.snapshot(), vec![3.0, 4.0, 5.0, 6.0]);
        assert_eq!(ring.recent(2), vec![5.0, 6.0]);
        ring.clear();
        assert!(ring.is_empty());
    }

    #[test]
    fn dsp_detects_speech_and_then_silence() {
        let mut dsp = DspProcessor::new(DspConfig::default());
        let speech = vec![0.2f32; 320];
        let mut started = false;
        for _ in 0..3 {
            let report = dsp.process_frame(&speech, 0.0);
            started |= report.speech_start;
        }
        assert!(started);
        let last = dsp.process_frame(&speech, 0.0);
        assert!(last.vad_active);
        assert_eq!(last.waveform.len(), WAVEFORM_BARS);

        let silence = vec![0.0f32; 320];
        let mut ended = false;
        for _ in 0..20 {
            let report = dsp.process_frame(&silence, 0.0);
            ended |= report.speech_end;
        }
        assert!(ended);
        assert!(!dsp.process_frame(&silence, 0.0).vad_active);
    }

    #[test]
    fn dsp_suppresses_echo_and_low_level_noise() {
        let mut dsp = DspProcessor::new(DspConfig::default());
        let quiet = vec![0.0008f32; 320];
        let report = dsp.process_frame(&quiet, 0.0);
        assert!(report.suppression_db > 0.0);
        let report = dsp.process_frame(&vec![0.03f32; 320], 0.05);
        assert!(report.echo_suppressed);
    }

    #[test]
    fn dsp_handles_vad_disabled_and_low_high_sensitivity() {
        let mut dsp = DspProcessor::new(DspConfig {
            voice_activity_detection: false,
            ..DspConfig::default()
        });
        let report = dsp.process_frame(&vec![0.2f32; 320], 0.0);
        assert!(report.speech_start);
        for _ in 0..12 {
            dsp.process_frame(&vec![0.0f32; 320], 0.0);
        }
        assert!(!dsp.process_frame(&vec![0.0f32; 320], 0.0).vad_active);

        let mut high = DspProcessor::new(DspConfig {
            sensitivity: "high".to_string(),
            ..DspConfig::default()
        });
        assert!(high.process_frame(&vec![0.2f32; 320], 0.0).speech_start);
        let mut low = DspProcessor::new(DspConfig {
            sensitivity: "low".to_string(),
            ..DspConfig::default()
        });
        assert!(!low.process_frame(&vec![0.2f32; 320], 0.0).speech_start);
        assert!(!low.process_frame(&vec![0.2f32; 320], 0.0).vad_active);
    }

    #[test]
    fn wav_header_is_a_valid_mono_pcm_file() {
        let wav = encode_wav(&[0.0, 0.5, -0.5], 16_000);
        assert_eq!(&wav[..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(wav.len(), 44 + 6);
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 16_000);
        assert_eq!(u16::from_le_bytes(wav[22..24].try_into().unwrap()), 1);
    }

    #[test]
    fn pcm_decode_and_resample_round_trip() {
        let encoded = BASE64.encode([0u8, 0, 255, 127, 0, 128]);
        let decoded = decode_pcm16_base64(&encoded).unwrap();
        assert_eq!(decoded.len(), 3);
        assert!((decoded[1] - 1.0).abs() < 0.01);
        assert!((decoded[2] + 1.0).abs() < 0.01);
        assert!(decode_pcm16_base64("not base64!!").is_err());
        assert!(decode_pcm16_base64("").unwrap().is_empty());

        let source: Vec<f32> = (0..48_000)
            .map(|i| (i as f32 / 48_000.0) * 2.0 - 1.0)
            .collect();
        let resampled = resample_linear(&source, 48_000, 16_000);
        assert_eq!(resampled.len(), 16_000);
        assert_eq!(resample_linear(&[], 48_000, 16_000).len(), 0);
        assert_eq!(resample_linear(&[0.5, 0.5], 16_000, 16_000), vec![0.5, 0.5]);
    }

    #[test]
    fn encrypted_cache_round_trip_and_rejects_tampering() {
        let key = [7u8; 32];
        let plaintext = b"temporary dictation audio bytes";
        let encrypted = encrypt_audio(&key, plaintext).unwrap();
        assert_eq!(&encrypted[..5], CACHE_MAGIC);
        assert_ne!(&encrypted[29..29 + plaintext.len()], plaintext.as_slice());
        assert_eq!(decrypt_audio(&key, &encrypted).unwrap(), plaintext);

        let other_key = [8u8; 32];
        assert!(decrypt_audio(&other_key, &encrypted).is_err());
        let mut tampered = encrypted.clone();
        tampered[30] ^= 0xff;
        assert!(decrypt_audio(&key, &tampered).is_err());
        assert!(decrypt_audio(&key, b"short").is_err());
    }

    #[test]
    fn encrypted_cache_files_are_written_and_cleared() {
        let dir = std::env::temp_dir().join(format!("deepwork-voice-test-{}", now_ms()));
        let key = [3u8; 32];
        let stats = write_encrypted_cache(&dir, &key, "session 1/unsafe", b"audio", 300).unwrap();
        assert_eq!(stats.files, 1);
        assert_eq!(stats.bytes, 5 + 24 + 5 + 32);
        let target = cache_audio_dir(&dir).join("session1unsafe.dwv");
        assert!(target.is_file());
        let payload = fs::read(&target).unwrap();
        assert_eq!(decrypt_audio(&key, &payload).unwrap(), b"audio");
        let stats = cache_stats(&cache_audio_dir(&dir), 300);
        assert_eq!(stats.files, 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn runtime_discovery_prefers_quantized_small_models() {
        let dir = std::env::temp_dir().join(format!("deepwork-voice-models-{}", now_ms()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("ggml-base-fp16.bin"), b"x").unwrap();
        fs::write(dir.join("ggml-tiny-q5_1.bin"), b"x").unwrap();
        fs::write(dir.join("notes.txt"), b"x").unwrap();
        let found = find_local_model(&dir).unwrap();
        assert_eq!(
            found.file_name().unwrap().to_str().unwrap(),
            "ggml-tiny-q5_1.bin"
        );
        let _ = fs::remove_dir_all(&dir);
        assert!(find_local_model(Path::new("Z:/definitely/not/here")).is_none());
    }

    #[test]
    fn status_reports_missing_model_without_network() {
        let dirs = VoiceDirs {
            models: PathBuf::from("Z:/deepwork-missing/models"),
            cache: PathBuf::from("Z:/deepwork-missing/cache"),
        };
        let status = build_status(&dirs, &[]);
        assert!(!status.available);
        assert_eq!(status.network, "disabled");
        assert_eq!(status.telemetry, "disabled");
        assert_eq!(status.accelerator, "cpu");
        assert_eq!(status.runtime_dir, "Embedded in DeepWork");
        assert!(status
            .reason
            .unwrap()
            .contains("embedded Whisper.cpp engine"));
        assert_eq!(status.install_steps.len(), 2);
        assert_eq!(infer_quantization("ggml-tiny-int8.bin"), "int8");
        assert_eq!(infer_quantization("ggml-base-fp16.bin"), "fp16");
        assert_eq!(infer_quantization("ggml-tiny-fp32.bin"), "fp32");
        assert_eq!(model_languages("ggml-tiny.en.bin"), vec!["en".to_string()]);
        assert_eq!(
            model_languages("ggml-tiny.en-q8_0.bin"),
            vec!["en".to_string()]
        );
        assert_eq!(model_languages("ggml-tiny.bin").len(), 9);
    }

    #[test]
    fn status_uses_bundled_model_when_local_folders_empty() {
        let bundled = std::env::temp_dir().join(format!("deepwork-bundled-models-{}", now_ms()));
        fs::create_dir_all(&bundled).unwrap();
        fs::write(bundled.join(BUNDLED_MODEL_FILE), b"x").unwrap();
        let dirs = VoiceDirs {
            models: PathBuf::from("Z:/deepwork-missing/models"),
            cache: PathBuf::from("Z:/deepwork-missing/cache"),
        };
        let status = build_status(&dirs, std::slice::from_ref(&bundled));
        assert!(status.available);
        assert!(status.reason.is_none());
        assert_eq!(status.model.as_deref(), Some(BUNDLED_MODEL_FILE));
        assert_eq!(
            status.model_id.as_deref(),
            Some("local:ggml-small-q5_1.bin")
        );
        assert_eq!(status.quantization, "int8");
        assert_eq!(status.accelerator, "cpu");
        assert_eq!(status.languages.len(), 9);
        assert_eq!(status.models_dir, bundled.display().to_string());
        let _ = fs::remove_dir_all(&bundled);
    }

    #[test]
    fn bundled_build_model_beats_stale_models_in_resource_folder() {
        let bundled = std::env::temp_dir().join(format!("deepwork-bundled-stale-{}", now_ms()));
        fs::create_dir_all(&bundled).unwrap();
        fs::write(bundled.join("ggml-base-q5_1.bin"), b"old").unwrap();
        fs::write(bundled.join("ggml-tiny-q8_0.bin"), b"older").unwrap();
        fs::write(bundled.join(BUNDLED_MODEL_FILE), b"current").unwrap();
        let dirs = VoiceDirs {
            models: PathBuf::from("Z:/deepwork-missing/models"),
            cache: PathBuf::from("Z:/deepwork-missing/cache"),
        };
        let status = build_status(&dirs, std::slice::from_ref(&bundled));
        assert_eq!(status.model.as_deref(), Some(BUNDLED_MODEL_FILE));
        assert_eq!(
            status.model_id.as_deref(),
            Some("local:ggml-small-q5_1.bin")
        );
        let _ = fs::remove_dir_all(&bundled);
    }

    #[test]
    fn local_model_override_wins_over_bundled_model() {
        let root = std::env::temp_dir().join(format!("deepwork-model-override-{}", now_ms()));
        let local = root.join("local");
        let bundled = root.join("bundled");
        fs::create_dir_all(&local).unwrap();
        fs::create_dir_all(&bundled).unwrap();
        fs::write(local.join("ggml-base-q5_1.bin"), b"x").unwrap();
        fs::write(bundled.join(BUNDLED_MODEL_FILE), b"x").unwrap();
        let dirs = VoiceDirs {
            models: local.clone(),
            cache: root.join("cache"),
        };
        let (found, from_bundle) =
            find_available_model(&dirs, std::slice::from_ref(&bundled)).unwrap();
        assert!(!from_bundle);
        assert_eq!(
            found.file_name().unwrap().to_str().unwrap(),
            "ggml-base-q5_1.bin"
        );
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn encrypted_vocabulary_cache_round_trips_and_reports_missing() {
        let dir = std::env::temp_dir().join(format!("deepwork-vocab-test-{}", now_ms()));
        let key = [5u8; 32];
        assert_eq!(read_encrypted_vocabulary(&dir, &key).unwrap(), None);
        let info =
            write_encrypted_vocabulary(&dir, &key, r#"[{"term":"DeepWork","weight":10}]"#).unwrap();
        assert!(info.encrypted);
        assert!(info.bytes > 30);
        assert_eq!(
            read_encrypted_vocabulary(&dir, &key).unwrap(),
            Some(r#"[{"term":"DeepWork","weight":10}]"#.to_string())
        );
        // A different key cannot read the encrypted custom vocabulary model.
        assert!(read_encrypted_vocabulary(&dir, &[6u8; 32]).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    #[ignore = "manual embedded whisper smoke test with DEEPWORK_VOICE_SMOKE_WAV"]
    fn embedded_whisper_transcribes_smoke_wav() {
        let wav_path = std::env::var("DEEPWORK_VOICE_SMOKE_WAV").unwrap();
        let bytes = fs::read(&wav_path).unwrap();
        let data_pos = bytes
            .windows(4)
            .position(|w| w == b"data")
            .expect("wav data chunk")
            + 8;
        let encoded = BASE64.encode(&bytes[data_pos..]);
        let model = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("voice")
            .join("models")
            .join(BUNDLED_MODEL_FILE);
        let cache = Arc::new(Mutex::new(None));
        let make_request = || VoiceTranscribeRequest {
            session_id: None,
            pcm_base64: encoded.clone(),
            sample_rate: 16_000,
            language: "en".to_string(),
            partial: Some(false),
            prompt: None,
        };
        let run = |cache: &Arc<Mutex<Option<CachedWhisper>>>| {
            transcribe_blocking(
                cache.clone(),
                Arc::new(Mutex::new(())),
                Arc::new(AtomicU64::new(0)),
                Arc::new(AtomicBool::new(false)),
                0,
                false,
                model.clone(),
                make_request(),
            )
            .unwrap()
        };
        let result = run(&cache);
        let cached = run(&cache);
        println!(
            "TRANSCRIPT: {} (first {} ms, cached {} ms)",
            result.text, result.latency_ms, cached.latency_ms
        );
        assert!(!result.text.trim().is_empty());
        assert_eq!(result.text, cached.text);
        assert!(result.latency_ms > 0);
    }

    #[test]
    #[ignore = "manual abort-callback smoke test with the bundled model"]
    fn embedded_whisper_abort_callback_stops_inference() {
        let model = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("voice")
            .join("models")
            .join(BUNDLED_MODEL_FILE);
        let context =
            WhisperContext::new_with_params(&model, WhisperContextParameters::default()).unwrap();
        let samples = vec![0.05f32; 16_000];
        let epoch = Arc::new(AtomicU64::new(5));
        let started = std::time::Instant::now();
        let result = run_whisper(&context, &samples, "en", None, Some((epoch, 4)));
        println!(
            "abort result: {:?} in {} ms",
            result,
            started.elapsed().as_millis()
        );
        assert!(result.is_err());
        assert!(started.elapsed().as_millis() < 1500);
    }

    #[test]
    fn prompt_is_trimmed_capped_and_free_of_nul() {
        assert_eq!(sanitize_prompt(None), None);
        assert_eq!(sanitize_prompt(Some("   ")), None);
        assert_eq!(
            sanitize_prompt(Some(" DeepWork, Kubernetes ")),
            Some("DeepWork, Kubernetes".to_string())
        );
        let cleaned = sanitize_prompt(Some("A\0B")).unwrap();
        assert!(!cleaned.contains('\0'));
        let long = "x".repeat(600);
        assert_eq!(
            sanitize_prompt(Some(&long)).unwrap().chars().count(),
            MAX_PROMPT_CHARS
        );
    }

    #[test]
    fn silence_never_reaches_the_model() {
        let encoded = BASE64.encode(vec![0u8; 6_400]);
        let result = transcribe_blocking(
            Arc::new(Mutex::new(None)),
            Arc::new(Mutex::new(())),
            Arc::new(AtomicU64::new(0)),
            Arc::new(AtomicBool::new(false)),
            0,
            false,
            PathBuf::from("Z:/definitely/missing-model.bin"),
            VoiceTranscribeRequest {
                session_id: None,
                pcm_base64: encoded,
                sample_rate: 16_000,
                language: "en".to_string(),
                partial: Some(false),
                prompt: None,
            },
        )
        .unwrap();
        assert!(result.text.is_empty());
    }

    #[test]
    fn transcription_rejects_unsupported_rates_and_overlong_clips() {
        assert!(validate_transcription_audio(0, 10).is_err());
        assert!(validate_transcription_audio(1, 10).is_err());
        assert!(validate_transcription_audio(7_999, 1_000).is_err());
        assert!(validate_transcription_audio(192_001, 1_000).is_err());
        assert!(validate_transcription_audio(8_000, 1_000).is_ok());
        assert!(validate_transcription_audio(16_000, 16_000 * 600).is_ok());
        assert!(validate_transcription_audio(192_000, 192_000 * 600).is_ok());
        assert!(validate_transcription_audio(16_000, 16_000 * 600 + 1).is_err());
        assert!(validate_transcription_audio(48_000, 48_000 * 600 + 1).is_err());
    }

    #[test]
    fn transcribe_blocking_rejects_a_hostile_sample_rate_before_touching_whisper() {
        let encoded = BASE64.encode(vec![0u8; 64]);
        let result = transcribe_blocking(
            Arc::new(Mutex::new(None)),
            Arc::new(Mutex::new(())),
            Arc::new(AtomicU64::new(0)),
            Arc::new(AtomicBool::new(false)),
            0,
            false,
            PathBuf::from("Z:/definitely/missing-model.bin"),
            VoiceTranscribeRequest {
                session_id: None,
                pcm_base64: encoded,
                sample_rate: 1,
                language: "en".to_string(),
                partial: Some(false),
                prompt: None,
            },
        );
        let error = result.expect_err("sample_rate 1 must be rejected");
        assert!(error.contains("sample rate"), "{error}");
    }

    #[test]
    fn audio_gate_rejects_silence_and_quiet_noise() {
        assert!(prepare_audio_for_whisper(&[]).is_none());
        assert!(prepare_audio_for_whisper(&vec![0.0f32; 16_000]).is_none());
        let noise: Vec<f32> = (0..16_000)
            .map(|index| 0.003 * ((index as f32) * 0.17).sin())
            .collect();
        assert!(prepare_audio_for_whisper(&noise).is_none());
        // Loud but perfectly steady noise and hum are background, not speech.
        let mut state = 123_456u32;
        let loud_noise: Vec<f32> = (0..32_000)
            .map(|_| {
                state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                0.025 * ((state >> 8) as f32 / 8_388_608.0 - 1.0)
            })
            .collect();
        assert!(prepare_audio_for_whisper(&loud_noise).is_none());
        let hum: Vec<f32> = (0..32_000)
            .map(|index| {
                0.025 * ((index as f32) * 2.0 * std::f32::consts::PI * 120.0 / 16_000.0).sin()
            })
            .collect();
        assert!(prepare_audio_for_whisper(&hum).is_none());
    }

    #[test]
    fn audio_gate_trims_silence_and_normalises_speech() {
        let mut clip = vec![0.0f32; 8_000];
        // Syllable-like bursts separated by short gaps.
        let mut speech = Vec::new();
        for burst in 0..5 {
            let frequency = 180.0 + burst as f32 * 60.0;
            speech.extend((0..1_000).map(|index| {
                0.2 * ((index as f32) * 2.0 * std::f32::consts::PI * frequency / 16_000.0).sin()
            }));
            speech.extend(std::iter::repeat_n(0.0f32, 600));
        }
        clip.extend(speech);
        clip.extend(vec![0.0f32; 8_000]);
        let prepared = prepare_audio_for_whisper(&clip).unwrap();
        assert!(prepared.len() < clip.len());
        assert!(prepared.len() >= 8_000);
        let peak = prepared
            .iter()
            .map(|sample| sample.abs())
            .fold(0.0f32, f32::max);
        assert!((peak - 0.9).abs() < 0.01);
    }

    #[test]
    fn transcript_cleanup_drops_sound_captions() {
        assert_eq!(clean_transcript("[Music]"), "");
        assert_eq!(clean_transcript(" [BLANK_AUDIO] "), "");
        assert_eq!(
            clean_transcript("(music) Hello there (laughter)"),
            "Hello there"
        );
        assert_eq!(clean_transcript("buy milk [Music]"), "buy milk");
        assert_eq!(clean_transcript("keep (this aside)"), "keep (this aside)");
        assert_eq!(clean_transcript("♪ ♪"), "");
        assert_eq!(collapse_whitespace("  one\n two\tthree "), "one two three");
    }

    #[test]
    fn cache_ids_are_sanitized() {
        assert_eq!(sanitize_cache_id("session 1/unsafe"), "session1unsafe");
        assert_eq!(sanitize_cache_id("abc_DEF-123"), "abc_DEF-123");
        assert!(sanitize_cache_id("!!!").starts_with("utterance-"));
        assert_eq!(collapse_whitespace("  one\n two\tthree "), "one two three");
        assert_eq!(rms_to_db(0.0), -120.0);
        assert_eq!(compute_rms(&[f32::NAN, 0.0]), 0.0);
    }
}
