import enUS from './settings/en-US.json';
import deDE from './settings/de-DE.json';
import frFR from './settings/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
