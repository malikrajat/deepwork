import enUS from './analytics/en-US.json';
import deDE from './analytics/de-DE.json';
import frFR from './analytics/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
