import {useEffect, useRef, useState} from 'react';

// dictation through the browser's speech recognition (Chrome); onText gets the whole transcript so far
type Rec = {SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any};
// live speech-to-text into the box; Chrome's built-in recognizer, so the prototype talks for real
export function useVoice(onText: (t: string) => void) {
  const [on, setOn] = useState(false);
  // Chromium builds without Google's speech key (Aside, Brave, Arc) answer 'network'; say so instead of listening to nothing
  const [dead, setDead] = useState(false);
  const rec = useRef<any>(null);
  const Ctor = (window as Rec).SpeechRecognition ?? (window as Rec).webkitSpeechRecognition;
  const start = () => {
    if (!Ctor || rec.current) return;
    const r = new Ctor(); r.continuous = true; r.interimResults = true;
    r.onresult = (e: any) => onText(Array.from(e.results as ArrayLike<any>).map(x => x[0].transcript).join(''));
    r.onend = () => { rec.current = null; setOn(false); };
    r.onerror = (e: any) => { if (e.error !== 'no-speech' && e.error !== 'aborted') setDead(true); };
    r.start(); rec.current = r; setOn(true);
  };
  const stop = () => { if (rec.current) { rec.current.onresult = null; rec.current.stop(); } };
  useEffect(() => () => rec.current?.abort(), []);
  return {on, start, stop, supported: !!Ctor && !dead};
}
