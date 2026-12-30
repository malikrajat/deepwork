import enUS from './contact/en-US.json';
import deDE from './contact/de-DE.json';
import frFR from './contact/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
