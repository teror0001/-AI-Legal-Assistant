import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import Layout from './components/Layout'
import Login from './pages/Login'
import Register from './pages/Register'
import Assistant from './pages/Assistant'
import Documents from './pages/Documents'
import Contracts from './pages/Contracts'
import History from './pages/History'

function RequireAuth({ children }: { children: JSX.Element }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  return children
}

export default function App() {
  const { user } = useAuth()

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/assistant" replace /> : <Login />} />
      <Route path="/register" element={user ? <Navigate to="/assistant" replace /> : <Register />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/assistant" element={<Assistant />} />
        <Route path="/documents" element={<Documents />} />
        <Route path="/contracts" element={<Contracts />} />
        <Route path="/history" element={<History />} />
      </Route>
      <Route path="*" element={<Navigate to="/assistant" replace />} />
    </Routes>
  )
}
