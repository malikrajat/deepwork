import enUS from './about/en-US.json';
import deDE from './about/de-DE.json';
import frFR from './about/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
