import enUS from './journal/en-US.json';
import deDE from './journal/de-DE.json';
import frFR from './journal/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
