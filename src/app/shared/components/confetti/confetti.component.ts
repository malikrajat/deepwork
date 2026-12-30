import { Component, input, signal, OnDestroy, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-confetti',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './confetti.component.html',
  styleUrl: './confetti.component.css',
})
export class ConfettiComponent implements OnDestroy {
  readonly sessionsBeforeLongBreak = input(4);
  isVisible = signal(false);
  particles: Array<{
    id: number;
    x: number;
    delay: number;
    color: string;
    size: number;
    ratio: number;
    rotation: number;
  }> = [];
  private hideTimeout: ReturnType<typeof setTimeout> | null = null;

  private readonly colors = [
    '#8b5cf6',
    '#06b6d4',
    '#ec4899',
    '#fbbf24',
    '#34d399',
    '#f87171',
    '#a78bfa',
    '#67e8f9',
  ];

  fire(): void {
    this.particles = Array.from({ length: 60 }, (_, i) => ({
      id: i,
      x: Math.random() * 100,
      delay: Math.random() * 1200,
      color: this.colors[Math.floor(Math.random() * this.colors.length)],
      size: 6 + Math.random() * 8,
      ratio: 0.4 + Math.random() * 1.2,
      rotation: Math.random() * 360,
    }));
    this.isVisible.set(true);

    this.hideTimeout = setTimeout(() => this.dismiss(), 4500);
  }

  dismiss(): void {
    this.isVisible.set(false);
    this.particles = [];
    if (this.hideTimeout) {
      clearTimeout(this.hideTimeout);
      this.hideTimeout = null;
    }
  }

  ngOnDestroy(): void {
    if (this.hideTimeout) clearTimeout(this.hideTimeout);
  }
}
