import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {Theme} from '@astryxdesign/core/theme';
import {themes, defaultThemeSlug} from '../astryx-themes';
import {Modes} from './desk/Modes';

// the app shell embeds the drill and passes its own theme, so a dark shell never opens a white page
const mode = new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light';
document.documentElement.style.colorScheme = mode;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Theme theme={themes[defaultThemeSlug as keyof typeof themes]} mode={mode}>
      <Modes />
    </Theme>
  </StrictMode>,
);
