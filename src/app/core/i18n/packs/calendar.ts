import enUS from './calendar/en-US.json';
import deDE from './calendar/de-DE.json';
import frFR from './calendar/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
