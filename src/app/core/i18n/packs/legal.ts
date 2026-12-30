import enUS from './legal/en-US.json';
import deDE from './legal/de-DE.json';
import frFR from './legal/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
