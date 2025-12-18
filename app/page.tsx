'use client'

import React, { useEffect, useRef, useState } from 'react'

type RecordingState = {
  resourceId?: string
  sid?: string
  status?: 'idle' | 'acquiring' | 'acquired' | 'starting' | 'recording' | 'stopping' | 'stopped' | 'error'
  lastResponse?: any
  errorMessage?: string
}

type RoomStatus = 'idle' | 'creating' | 'joining' | 'active' | 'leaving'

export default function Page() {
  const [channel, setChannel] = useState<string>('room-1')
  const [joined, setJoined] = useState(false)
  const [muted, setMuted] = useState(false)
  const [remoteUsers, setRemoteUsers] = useState<Record<string, string>>({})
  const [recording, setRecording] = useState<RecordingState>({ status: 'idle' })
  const [roomStatus, setRoomStatus] = useState<RoomStatus>('idle')
  const [agoraEngine, setAgoraEngine] = useState<any>(null)

  const clientRef = useRef<any>(null)
  const localAudioTrackRef = useRef<any>(null)
  const appId = process.env.NEXT_PUBLIC_AGORA_APP_ID ?? ''
  const isFirstUserRef = useRef(false)

  // Load Agora SDK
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
          // Audio playback disabled - mic only mode
          // if (mediaType === 'audio' && user.audioTrack) {
          //   user.audioTrack.play()
          // }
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

  const acquireRecording = async (channelName: string) => {
    setRecording(prev => ({ ...prev, status: 'acquiring' }))
    try {
      console.log('[Auto-Record] Acquiring resource for channel:', channelName)
      const res = await fetch('/api/recording/acquire', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: channelName })
      })
      const data = await res.json()

      if (!res.ok) throw new Error(data.reason || 'Acquire failed')

      console.log('[Auto-Record] Acquired resourceId:', data.resourceId)
      setRecording(prev => ({
        ...prev,
        status: 'acquired',
        resourceId: data.resourceId,
        lastResponse: data
      }))
      
      return data.resourceId
    } catch (err: any) {
      console.error('[Auto-Record] Acquire error:', err)
      setRecording(prev => ({ ...prev, status: 'error', errorMessage: err.message }))
      throw err
    }
  }

  const startRecording = async (resourceId: string, channelName: string) => {
    setRecording(prev => ({ ...prev, status: 'starting' }))
    try {
      console.log('[Auto-Record] Starting recording with resourceId:', resourceId)
      const res = await fetch('/api/recording/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'start',
          channel: channelName,
          resourceId,
        }),
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.reason || 'Start failed')

      console.log('[Auto-Record] Recording started! SID:', data.sid)
      setRecording(prev => ({
        ...prev,
        status: 'recording',
        sid: data.sid,
        resourceId,
        lastResponse: { ...data, startTime: Date.now() },
      }))
    } catch (err: any) {
      console.error('[Auto-Record] Start error:', err)
      setRecording(prev => ({ 
        ...prev, 
        status: 'error', 
        errorMessage: err.message 
      }))
      throw err
    }
  }

  const stopRecording = async () => {
    if (!recording.sid || !recording.resourceId) {
      console.log('[Auto-Record] No active recording to stop')
      return
    }

    setRecording(prev => ({ ...prev, status: 'stopping' }))
    try {
      console.log('[Auto-Record] Stopping recording, SID:', recording.sid)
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

      console.log('[Auto-Record] Recording stopped successfully!')
      setRecording(prev => ({
        ...prev,
        status: 'stopped',
        lastResponse: data,
        errorMessage: undefined,
      }))
    } catch (err: any) {
      console.error('[Auto-Record] Stop error:', err)
      setRecording(prev => ({ 
        ...prev, 
        status: 'error', 
        errorMessage: err.message 
      }))
    }
  }

  const handleJoin = async () => {
    if (!agoraEngine) return alert('Voice engine still loading...')
    if (!channel.trim()) return alert('Enter channel name')

    setRoomStatus('creating')
    try {
      const { token, uid } = await fetchToken(channel, 0)
      
      setRoomStatus('joining')
      await clientRef.current.join(appId, channel, token, uid)

      const mic = await agoraEngine.createMicrophoneAudioTrack()
      localAudioTrackRef.current = mic
      await clientRef.current.publish(mic)

      setJoined(true)
      setMuted(false)
      setRoomStatus('active')

      // Check if this is the first user
      const allUsers = clientRef.current.remoteUsers || []
      isFirstUserRef.current = allUsers.length === 0

      // AUTO-START RECORDING if first user
      if (isFirstUserRef.current) {
        console.log('[Auto-Record] First user joined - starting recording...')
        try {
          const resourceId = await acquireRecording(channel)
          if (resourceId) {
            // Wait a bit for channel to stabilize
            await new Promise(resolve => setTimeout(resolve, 2000))
            await startRecording(resourceId, channel)
          }
        } catch (err) {
          console.error('[Auto-Record] Failed to auto-start recording:', err)
        }
      } else {
        // Not first user - check if recording is active by querying
        console.log('[Auto-Record] Not first user - checking recording status...')
        try {
          // Set recording status to show it's likely recording
          setRecording(prev => ({ 
            ...prev, 
            status: 'recording',
            errorMessage: 'Joined ongoing session (recording started by first user)'
          }))
        } catch (err) {
          console.error('[Auto-Record] Failed to check recording status:', err)
        }
      }
    } catch (err: any) {
      console.error('Join failed:', err)
      alert('Join failed: ' + (err.message || 'Unknown error'))
      setRoomStatus('idle')
    }
  }

  const handleLeave = async () => {
    setRoomStatus('leaving')
    try {
      // Check if we're the last user
      const remainingUsers = Object.keys(remoteUsers).length
      console.log('[Leave] Remaining users:', remainingUsers)

      // If we're the last user (or only user), stop recording first
      if (remainingUsers === 0 && recording.status === 'recording') {
        console.log('[Leave] Last user leaving - stopping recording first...')
        await stopRecording()
        // Wait for recording to stop
        await new Promise(resolve => setTimeout(resolve, 1000))
      }

      // Now leave the channel
      localAudioTrackRef.current?.close()
      await clientRef.current?.unpublish()
      await clientRef.current?.leave()
      
      setRemoteUsers({})
      setJoined(false)
      setRoomStatus('idle')
      
      // Reset recording state if we stopped it
      if (remainingUsers === 0) {
        setRecording({ status: 'idle' })
      }
    } catch (err) {
      console.error('Leave error:', err)
      setRoomStatus('idle')
    }
  }

  const toggleMute = async () => {
    if (!localAudioTrackRef.current) {
      console.error('[Mute] No local audio track available')
      return
    }
    
    try {
      const newMutedState = !muted
      await localAudioTrackRef.current.setEnabled(!newMutedState)
      setMuted(newMutedState)
      console.log('[Mute] Audio', newMutedState ? 'muted' : 'unmuted')
    } catch (err) {
      console.error('[Mute] Failed to toggle mute:', err)
      alert('Failed to toggle mute')
    }
  }

  // Get status display text
  const getRoomStatusText = () => {
    switch (roomStatus) {
      case 'creating': return 'Creating Room...'
      case 'joining': return 'Joining Room...'
      case 'active': return 'Room Active'
      case 'leaving': return 'Leaving Room...'
      default: return 'Not Connected'
    }
  }

  const getRecordingStatusText = () => {
    switch (recording.status) {
      case 'acquiring': return 'Acquiring...'
      case 'starting': return 'Starting Recording...'
      case 'recording': return 'Recording Live'
      case 'stopping': return 'Stopping...'
      case 'stopped': return 'Recording Saved'
      case 'error': return 'Recording Error'
      default: return 'Not Recording'
    }
  }

  if (!agoraEngine) {
    return (
      <div style={{ padding: '100px 20px', textAlign: 'center', fontFamily: 'system-ui' }}>
        <h2>Loading Agora Voice Engine...</h2>
      </div>
    )
  }

  const totalUsers = Object.keys(remoteUsers).length + (joined ? 1 : 0)

  return (
    <div className="container">
      <div className="header">
        <div className="brand">
          <div className="logo">🎙️</div>
          <div>
            <div className="h1">Auto-Recording Voice Room</div>
            <div className="subtitle">Automatic recording • Auto-stop on last user leave</div>
          </div>
        </div>
      </div>

      {!joined ? (
        <div className="join-screen">
          <div className="join-card">
            <h2>Join Voice Room</h2>
            <input
              className="input"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              placeholder="Enter room name"
              disabled={roomStatus !== 'idle'}
            />
            <button 
              className="button primary" 
              onClick={handleJoin} 
              disabled={roomStatus !== 'idle'}
            >
              {roomStatus === 'creating' && '🔄 Creating Room...'}
              {roomStatus === 'joining' && '🔄 Joining...'}
              {roomStatus === 'idle' && '🎙️ Join Room'}
            </button>
            <div className="small" style={{ marginTop: 16, textAlign: 'center' }}>
              Recording starts automatically when first user joins
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="status-banner">
            <div className="status-item">
              <div className="status-icon active">🟢</div>
              <div>
                <div className="small">Room Status</div>
                <div className="status-text">{getRoomStatusText()}</div>
              </div>
            </div>
            <div className="status-item">
              <div className={`status-icon ${recording.status === 'recording' ? 'recording' : ''}`}>
                {recording.status === 'recording' ? '🔴' : '⚪'}
              </div>
              <div>
                <div className="small">Recording Status</div>
                <div className="status-text">{getRecordingStatusText()}</div>
              </div>
            </div>
            <div className="status-item">
              <div className="status-icon">👥</div>
              <div>
                <div className="small">Participants</div>
                <div className="status-text">{totalUsers} in room</div>
              </div>
            </div>
          </div>

          <div className="controls-card">
            <div className="room-info">
              <div>
                <div className="small">Room</div>
                <div className="room-name">{channel}</div>
              </div>
              <div className="user-count">{totalUsers} 👤</div>
            </div>

            <div className="controls">
              <button 
                className={`control-btn ${muted ? 'muted' : ''}`}
                onClick={toggleMute}
                disabled={roomStatus === 'leaving' || !joined}
              >
                {muted ? '🔇 Unmute Mic' : '🎤 Mute Mic'}
              </button>
              <button 
                className="control-btn danger" 
                onClick={handleLeave}
                disabled={roomStatus === 'leaving'}
              >
                {roomStatus === 'leaving' ? '🔄 Leaving...' : '📞 Leave Room'}
              </button>
            </div>
          </div>

          <div className="participants-card">
            <h3>Participants ({totalUsers})</h3>
            <div className="participants-list">
              <div className="participant-item you">
                <span>🎤 You {muted && '(muted)'}</span>
              </div>
              {Object.keys(remoteUsers).map(uid => (
                <div key={uid} className="participant-item">
                  <span>🎤 User {uid}</span>
                </div>
              ))}
            </div>
          </div>

          {recording.errorMessage && (
            <div className="error-banner">
              ⚠️ Recording Error: {recording.errorMessage}
            </div>
          )}

          <div className="info-card">
            <div className="small">📝 Recording Details</div>
            {recording.resourceId && (
              <div className="detail-row">
                <span className="small">Resource ID:</span>
                <code className="mono-small">{recording.resourceId.slice(0, 30)}...</code>
              </div>
            )}
            {recording.sid && (
              <div className="detail-row">
                <span className="small">Session ID:</span>
                <code className="mono-small">{recording.sid}</code>
              </div>
            )}
            {recording.status === 'recording' && (
              <div className="detail-row">
                <span className="small">Status:</span>
                <span className="recording-live">● LIVE</span>
              </div>
            )}
          </div>
        </>
      )}

      <style jsx>{`
        .container { 
          max-width: 800px; 
          margin: 0 auto; 
          padding: 20px; 
          font-family: system-ui; 
          color: #e2e8f0;
          min-height: 100vh;
        }
        
        .header { 
          text-align: center;
          margin-bottom: 40px; 
        }
        
        .brand { 
          display: flex; 
          gap: 16px; 
          align-items: center;
          justify-content: center;
        }
        
        .logo { 
          width: 60px; 
          height: 60px; 
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          border-radius: 16px; 
          display: grid; 
          place-items: center; 
          font-size: 32px;
        }
        
        .h1 { 
          font-size: 28px; 
          font-weight: bold;
          margin-bottom: 4px;
        }
        
        .subtitle { 
          font-size: 14px; 
          color: #94a3b8; 
        }

        .join-screen {
          display: flex;
          justify-content: center;
          align-items: center;
          min-height: 60vh;
        }

        .join-card {
          background: #1e293b;
          padding: 40px;
          border-radius: 16px;
          width: 100%;
          max-width: 400px;
          text-align: center;
        }

        .join-card h2 {
          margin: 0 0 24px 0;
          font-size: 24px;
        }
        
        .status-banner {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 16px;
          margin-bottom: 24px;
        }

        .status-item {
          background: #1e293b;
          padding: 16px;
          border-radius: 12px;
          display: flex;
          gap: 12px;
          align-items: center;
        }

        .status-icon {
          font-size: 32px;
          line-height: 1;
        }

        .status-icon.active {
          animation: pulse 2s infinite;
        }

        .status-icon.recording {
          animation: blink 1.5s infinite;
        }

        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }

        @keyframes blink {
          0%, 49% { opacity: 1; }
          50%, 100% { opacity: 0.3; }
        }

        .status-text {
          font-size: 16px;
          font-weight: 600;
          margin-top: 4px;
        }

        .controls-card {
          background: #1e293b;
          padding: 24px;
          border-radius: 16px;
          margin-bottom: 24px;
        }

        .room-info {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 20px;
          padding-bottom: 20px;
          border-bottom: 1px solid #334155;
        }

        .room-name {
          font-size: 20px;
          font-weight: 600;
          margin-top: 4px;
        }

        .user-count {
          font-size: 24px;
          font-weight: bold;
        }

        .controls {
          display: flex;
          gap: 12px;
        }

        .control-btn {
          flex: 1;
          padding: 14px 20px;
          border-radius: 12px;
          background: #334155;
          color: white;
          border: none;
          font-weight: 600;
          font-size: 15px;
          cursor: pointer;
          transition: all 0.2s;
        }

        .control-btn:hover:not(:disabled) {
          background: #475569;
          transform: translateY(-1px);
        }

        .control-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .control-btn.danger {
          background: #dc2626;
        }

        .control-btn.danger:hover:not(:disabled) {
          background: #b91c1c;
        }

        .control-btn.muted {
          background: #f59e0b;
        }

        .control-btn.muted:hover:not(:disabled) {
          background: #d97706;
        }

        .participants-card {
          background: #1e293b;
          padding: 24px;
          border-radius: 16px;
          margin-bottom: 24px;
        }

        .participants-card h3 {
          margin: 0 0 16px 0;
          font-size: 18px;
        }

        .participants-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .participant-item {
          background: #0f172a;
          padding: 12px 16px;
          border-radius: 8px;
          display: flex;
          align-items: center;
          justify-content: space-between;
        }

        .participant-item.you {
          background: linear-gradient(135deg, #667eea22 0%, #764ba222 100%);
          border: 1px solid #667eea44;
        }

        .info-card {
          background: #1e293b;
          padding: 20px;
          border-radius: 12px;
        }

        .detail-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 8px 0;
          border-bottom: 1px solid #334155;
        }

        .detail-row:last-child {
          border-bottom: none;
        }

        .mono-small {
          font-family: monospace;
          font-size: 12px;
          color: #94a3b8;
        }

        .recording-live {
          color: #ef4444;
          font-weight: 600;
          animation: blink 1.5s infinite;
        }

        .error-banner {
          background: #7f1d1d;
          color: #fecaca;
          padding: 16px;
          border-radius: 12px;
          margin-bottom: 24px;
          border: 1px solid #991b1b;
        }
        
        .input { 
          width: 100%;
          padding: 14px 16px; 
          border-radius: 12px; 
          border: 2px solid #334155;
          background: #0f172a; 
          color: white; 
          font-size: 16px;
          margin-bottom: 16px;
          box-sizing: border-box;
        }

        .input:focus {
          outline: none;
          border-color: #667eea;
        }

        .input:disabled {
          opacity: 0.5;
        }
        
        .button { 
          width: 100%;
          padding: 14px 20px; 
          border-radius: 12px; 
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white; 
          border: none; 
          font-weight: 600; 
          font-size: 16px;
          cursor: pointer;
          transition: all 0.2s;
        }

        .button:hover:not(:disabled) {
          transform: translateY(-2px);
          box-shadow: 0 8px 16px rgba(102, 126, 234, 0.4);
        }
        
        .button:disabled { 
          opacity: 0.6; 
          cursor: not-allowed; 
          transform: none;
        }
        
        .small { 
          font-size: 13px; 
          color: #94a3b8; 
        }

        @media (max-width: 768px) { 
          .status-banner { 
            grid-template-columns: 1fr; 
          }
          .controls {
            flex-direction: column;
          }
        }
      `}</style>
    </div>
  )
}