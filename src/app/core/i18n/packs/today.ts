import enUS from './today/en-US.json';
import deDE from './today/de-DE.json';
import frFR from './today/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
