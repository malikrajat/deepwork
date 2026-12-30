import enUS from './reminders/en-US.json';
import deDE from './reminders/de-DE.json';
import frFR from './reminders/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
