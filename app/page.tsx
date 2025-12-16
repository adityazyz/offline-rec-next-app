'use client'

import React, { useEffect, useRef, useState } from 'react'

type RecordingState = {
  resourceId?: string
  sid?: string
  status?: 'idle' | 'acquired' | 'recording' | 'stopped' | 'error'
  lastResponse?: any
  errorMessage?: string
}

export default function Page() {
  const [channel, setChannel] = useState<string>('room-1')
  const [joined, setJoined] = useState(false)
  const [muted, setMuted] = useState(false)
  const [remoteUsers, setRemoteUsers] = useState<Record<string, string>>({})
  const [recording, setRecording] = useState<RecordingState>({ status: 'idle' })
  const [loading, setLoading] = useState(false)
  const [agoraEngine, setAgoraEngine] = useState<any>(null)

  const clientRef = useRef<any>(null)
  const localAudioTrackRef = useRef<any>(null)
  const appId = process.env.NEXT_PUBLIC_AGORA_APP_ID ?? ''

  // Load Agora SDK safely — NO SSR CRASH
  useEffect(() => {
    const loadAgora = async () => {
      if (typeof window === 'undefined') return

      try {
        const module = await import('agora-rtc-sdk-ng')
        const AgoraRTC = module.default
        setAgoraEngine(AgoraRTC)

        const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' })
        clientRef.current = client

        client.on('user-published', async (user: any, mediaType: 'audio' | 'video') => {
          await client.subscribe(user, mediaType)
          if (mediaType === 'audio' && user.audioTrack) {
            user.audioTrack.play()
          }
          setRemoteUsers(prev => ({ ...prev, [String(user.uid)]: String(user.uid) }))
        })

        client.on('user-unpublished', (user: any) => {
          setRemoteUsers(prev => {
            const copy = { ...prev }
            delete copy[String(user.uid)]
            return copy
          })
        })

        client.on('user-left', (user: any) => {
          setRemoteUsers(prev => {
            const copy = { ...prev }
            delete copy[String(user.uid)]
            return copy
          })
        })
      } catch (err) {
        console.error('Failed to load AgoraRTC SDK:', err)
        alert('Failed to load voice engine')
      }
    }

    loadAgora()
  }, [])

  const fetchToken = async (channelName: string, uid = 0) => {
    const res = await fetch('/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelName, uid })
    })
    if (!res.ok) throw new Error('Failed to get token')
    return res.json()
  }

  const handleJoin = async () => {
    if (!agoraEngine) return alert('Voice engine still loading...')
    if (!channel.trim()) return alert('Enter channel name')

    setLoading(true)
    try {
      const { token, uid } = await fetchToken(channel, 0)
      await clientRef.current.join(appId, channel, token, uid)

      const mic = await agoraEngine.createMicrophoneAudioTrack()
      localAudioTrackRef.current = mic
      await clientRef.current.publish(mic)

      setJoined(true)
      setMuted(false)
    } catch (err: any) {
      console.error('Join failed:', err)
      alert('Join failed: ' + (err.message || 'Unknown error'))
    } finally {
      setLoading(false)
    }
  }

  const handleLeave = async () => {
    try {
      localAudioTrackRef.current?.close()
      await clientRef.current?.unpublish()
      await clientRef.current?.leave()
      setRemoteUsers({})
      setJoined(false)
    } catch (err) {
      console.error('Leave error:', err)
    }
  }

  const toggleMute = async () => {
    if (!localAudioTrackRef.current) return
    const enabled = !muted
    await localAudioTrackRef.current.setEnabled(enabled)
    setMuted(!enabled)
  }

  // Cloud Recording Functions
  const acquireRecording = async () => {
    setLoading(true)
    try {
      console.log('[Acquire] Requesting resource for channel:', channel)
      const res = await fetch('/api/recording/acquire', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel })
      })
      const data = await res.json()

      if (!res.ok) throw new Error(data.reason || 'Acquire failed')

      setRecording({
        status: 'acquired',
        resourceId: data.resourceId,
        lastResponse: data
      })
      
      return data.resourceId // RETURN the resourceId
    } catch (err: any) {
      setRecording({ status: 'error', errorMessage: err.message })
      throw err
    } finally {
      setLoading(false)
    }
  }

  const startRecording = async () => {
    setLoading(true)
    try {
      // Get resourceId either from state or by acquiring new one
      let resourceId = recording.resourceId
      if (!resourceId) {
        console.log('[Start] No resourceId, acquiring first...')
        resourceId = await acquireRecording() // AWAIT the return value
        if (!resourceId) throw new Error('No resourceId after acquire')
      }

      console.log('[Start] Starting recording with resourceId:', resourceId)
      const res = await fetch('/api/recording/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'start',
          channel,
          resourceId,
        }),
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.reason || 'Start failed')

      setRecording(prev => ({
        ...prev,
        status: 'recording',
        sid: data.sid,
        resourceId,
        lastResponse: data,
      }))
    } catch (err: any) {
      setRecording(prev => ({ 
        ...prev, 
        status: 'error', 
        errorMessage: err.message 
      }))
    } finally {
      setLoading(false)
    }
  }

  const stopRecording = async () => {
    if (!recording.sid || !recording.resourceId) {
      alert('No active recording to stop')
      return
    }

    setLoading(true)
    try {
      console.log('[Stop] Stopping recording with sid:', recording.sid, 'resourceId:', recording.resourceId)
      const res = await fetch('/api/recording/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'stop',
          channel,
          resourceId: recording.resourceId,
          sid: recording.sid,
        }),
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.reason || 'Stop failed')

      setRecording(prev => ({
        ...prev,
        status: 'stopped',
        lastResponse: data,
        errorMessage: undefined,
      }))
      alert('Recording saved to S3!')
    } catch (err: any) {
      console.error('[Stop] Error:', err)
      setRecording(prev => ({ 
        ...prev, 
        status: 'error', 
        errorMessage: err.message 
      }))
    } finally {
      setLoading(false)
    }
  }

  if (!agoraEngine) {
    return (
      <div style={{ padding: '100px 20px', textAlign: 'center', fontFamily: 'system-ui' }}>
        <h2>Loading Agora Voice Engine...</h2>
      </div>
    )
  }

  return (
    <div className="container">
      <div className="header">
        <div className="brand">
          <div className="logo">AG</div>
          <div>
            <div className="h1">Agora Voice — Cloud Recording</div>
            <div className="subtitle">Next.js App Router • Fully Working • No SSR Crash</div>
          </div>
        </div>
        <div className="small">App ID: {appId || 'NOT SET'}</div>
      </div>

      <div className="controls">
        <input
          className="input"
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
          disabled={joined}
          placeholder="Channel name"
        />
        {!joined ? (
          <button className="button" onClick={handleJoin} disabled={loading}>
            {loading ? 'Joining...' : 'Join Channel'}
          </button>
        ) : (
          <>
            <button className="button ghost" onClick={toggleMute}>
              {muted ? 'Unmute' : 'Mute'}
            </button>
            <button className="button ghost" onClick={handleLeave}>Leave</button>
          </>
        )}
      </div>

      <div className="row">
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div className="small">Session</div>
              <div style={{ fontSize: 18, marginTop: 6 }}>{joined ? 'Connected' : 'Disconnected'}</div>
              <div className="small" style={{ marginTop: 8 }}>Channel: {channel}</div>
              <div className="small">Mic: {muted ? 'Muted' : 'On'}</div>
            </div>
            <div className={'status-dot ' + (joined ? 'status-on' : 'status-off')}></div>
          </div>

          <div className="remote-list" style={{ marginTop: 12 }}>
            <div className="small">Remote Users ({Object.keys(remoteUsers).length})</div>
            {Object.keys(remoteUsers).length === 0 ? (
              <div className="small" style={{ marginTop: 8 }}>No one else</div>
            ) : (
              Object.keys(remoteUsers).map(uid => (
                <div key={uid} className="remote-item">User {uid}</div>
              ))
            )}
          </div>
        </div>

        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div className="small">Cloud Recording</div>
              <div style={{ fontSize: 18, marginTop: 6 }}>
                {recording.status === 'recording' ? 'Recording...' :
                 recording.status === 'acquired' ? 'Ready' :
                 recording.status === 'stopped' ? 'Saved!' :
                 recording.status === 'error' ? 'Error' : 'Idle'}
              </div>
              <div className="small" style={{ marginTop: 8 }}>
                Resource: {recording.resourceId?.slice(0, 20) || '-'}
              </div>
              <div className="small">SID: {recording.sid || '-'}</div>
              {recording.errorMessage && (
                <div className="small" style={{ marginTop: 8, color: '#ef4444' }}>
                  {recording.errorMessage}
                </div>
              )}
            </div>
            <div className={
              'status-dot ' +
              (recording.status === 'recording' ? 'status-on' :
               recording.status === 'error' ? 'status-error' : 'status-off')
            }></div>
          </div>

          <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="button"
              onClick={startRecording}
              disabled={loading || recording.status === 'recording'}
            >
              {loading ? 'Starting...' : 'Start Recording'}
            </button>
            <button
              className="button ghost"
              onClick={stopRecording}
              disabled={loading || recording.status !== 'recording'}
            >
              Stop Recording
            </button>
            <button className="button ghost" onClick={acquireRecording} disabled={loading}>
              Acquire
            </button>
          </div>

          <div style={{ marginTop: 16 }}>
            <div className="small">Last Response</div>
            <pre className="json-box">
              {recording.lastResponse ? JSON.stringify(recording.lastResponse, null, 2) : '—'}
            </pre>
          </div>
        </div>
      </div>

      <div className="footer">
        <div className="small">
          Files saved to your bucket as:<br />
          <code>recordings/kjuhgu/...</code>
        </div>
        <div className="small" style={{ marginTop: 8, color: '#94a3b8' }}>
          No SSR crash • Recording works • Ready for production
        </div>
      </div>

      <style jsx>{`
        .container { max-width: 1000px; margin: 0 auto; padding: 20px; font-family: system-ui; color: #e2e8f0; }
        .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 30px; }
        .brand { display: flex; gap: 16px; align-items: center; }
        .logo { width: 50px; height: 50px; background: #0f172a; border-radius: 12px; display: grid; place-items: center; font-size: 24px; font-weight: bold; }
        .h1 { font-size: 24px; font-weight: bold; }
        .subtitle { font-size: 14px; color: #94a3b8; }
        .controls { display: flex; gap: 12px; margin-bottom: 30px; }
        .input { padding: 12px 16px; border-radius: 8px; border: none; background: #1e293b; color: white; flex: 1; }
        .button { padding: 12px 20px; border-radius: 8px; background: #3b82f6; color: white; border: none; font-weight: 600; cursor: pointer; }
        .button:disabled { opacity: 0.5; cursor: not-allowed; }
        .button.ghost { background: transparent; border: 1px solid #475569; }
        .row { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
        .card { background: #1e293b; padding: 20px; border-radius: 12px; }
        .small { font-size: 13px; color: #94a3b8; }
        .status-dot { width: 16px; height: 16px; border-radius: 50%; }
        .status-on { background: #22c55e; box-shadow: 0 0 15px #22c55e88; }
        .status-off { background: #475569; }
        .status-error { background: #ef4444; }
        .remote-item { background: #0f172a; padding: 8px 12px; border-radius: 6px; margin: 4px 0; }
        .json-box { background: #0f172a; padding: 12px; border-radius: 8px; font-size: 12px; max-height: 200px; overflow: auto; margin-top: 8px; }
        .footer { margin-top: 40px; text-align: center; }
        @media (max-width: 768px) { .row { grid-template-columns: 1fr; } }
      `}</style>
    </div>
  )
}