import enUS from './shared/en-US.json';
import deDE from './shared/de-DE.json';
import frFR from './shared/fr-FR.json';
import { registerLocalePack } from '../catalogs';

registerLocalePack({
  'en-US': enUS,
  'de-DE': deDE,
  'fr-FR': frFR,
});
