import enUS from './dashboard/en-US.json';
import deDE from './dashboard/de-DE.json';
import frFR from './dashboard/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
