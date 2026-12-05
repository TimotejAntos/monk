import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/onest';
import './styles.css';
import App from './App.jsx';
import Nudge from './components/Nudge.jsx';
import Widget from './components/Widget.jsx';

// The same page also draws the small windows: "is this a distraction?" (#nudge) and the floating bar (#widget).
const hash = window.location.hash;
const isNudge = hash === '#nudge';
const isWidget = hash === '#widget';
if (isNudge || isWidget) document.documentElement.classList.add('is-nudge');
if (isWidget) document.documentElement.classList.add('is-widget');

createRoot(document.getElementById('root')).render(isNudge ? <Nudge /> : isWidget ? <Widget /> : <App />);
