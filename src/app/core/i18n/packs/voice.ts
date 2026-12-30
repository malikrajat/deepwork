import enUS from './voice/en-US.json';
import deDE from './voice/de-DE.json';
import frFR from './voice/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
