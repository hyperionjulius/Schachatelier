import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/manrope';
import './style.css';
import App from './App.jsx';
import './studio.css';

import './workspace.css';
class Recovery extends React.Component {
  state = { failed:false };
  static getDerivedStateFromError() { return {failed:true}; }
  render() {
    return this.state.failed ? <main className="boot">
      <h1>Die Ansicht konnte nicht aufgebaut werden.</h1>
      <p>Deine gespeicherte Partie bleibt erhalten.</p>
      <button className="primary" onClick={()=>location.reload()}>Brett neu laden</button>
      <button className="tool" onClick={()=>location.replace('?recovery=1')}>Ohne gespeicherte Runde öffnen</button>
    </main> : this.props.children;
  }
}
createRoot(document.getElementById('root')).render(<Recovery><App /></Recovery>);
