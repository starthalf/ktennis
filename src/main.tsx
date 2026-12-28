import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './lib/auth'
import { OrgProvider } from './lib/org'
import { ToastProvider } from './components/ui'
import './styles.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <OrgProvider><ToastProvider>
          <App />
        </ToastProvider></OrgProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
