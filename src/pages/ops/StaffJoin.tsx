import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { rpc } from '../../lib/supabase'
import { ErrorBox, Spinner, TopBar } from '../../components/ui'

export default function StaffJoin() {
  const { token = '' } = useParams()
  const nav = useNavigate()
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    rpc<string>('join_staff', { p_token: token }).then(t => nav(`/ops/${t}`, { replace: true })).catch(e => setErr(e.message))
  }, [token, nav])
  return <><TopBar back="/" title="운영진 합류" />{err ? <ErrorBox msg={err} /> : <Spinner />}</>
}
