import enUS from './habits/en-US.json';
import deDE from './habits/de-DE.json';
import frFR from './habits/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
