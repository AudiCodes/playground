// Electron's <webview> tag (desktop app only, see Web.tsx and desktop/lib/webview.js)
import 'react';
declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {src?: string; partition?: string};
    }
  }
}
