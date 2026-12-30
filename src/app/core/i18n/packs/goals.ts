import enUS from './goals/en-US.json';
import deDE from './goals/de-DE.json';
import frFR from './goals/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
