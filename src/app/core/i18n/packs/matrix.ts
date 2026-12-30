import enUS from './matrix/en-US.json';
import deDE from './matrix/de-DE.json';
import frFR from './matrix/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
