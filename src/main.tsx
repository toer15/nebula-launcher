import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { installDemoBridge } from './demo'
import './styles.css'
import './extra.css'

installDemoBridge()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
