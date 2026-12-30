import enUS from './progress/en-US.json';
import deDE from './progress/de-DE.json';
import frFR from './progress/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
