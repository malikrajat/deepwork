import enUS from './time/en-US.json';
import deDE from './time/de-DE.json';
import frFR from './time/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
