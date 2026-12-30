import enUS from './breakdown/en-US.json';
import deDE from './breakdown/de-DE.json';
import frFR from './breakdown/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
