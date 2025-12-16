// app/api/recording/control/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { RtcTokenBuilder, RtcRole } from 'agora-token'

// Disable ALL caching for this route
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const revalidate = 0
export const fetchCache = 'force-no-store'

// IMPORTANT: Use a consistent UID for the recording bot - MUST MATCH ACQUIRE
const RECORDING_UID = '999'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { action, channel, resourceId, sid } = body

    console.log('[Control Route] Action:', action, 'Channel:', channel)

    if (!action || !channel) {
      return NextResponse.json(
        { error: 'action and channel required' },
        { status: 400 }
      )
    }

    const appId = process.env.AGORA_APP_ID
    const customerId = process.env.AGORA_CUSTOMER_ID
    const customerSecret = process.env.AGORA_CUSTOMER_SECRET
    const appCertificate = process.env.AGORA_APP_CERTIFICATE

    if (!appId || !customerId || !customerSecret) {
      console.error('[Control Route] Missing Agora credentials')
      return NextResponse.json(
        { error: 'Agora credentials missing' },
        { status: 500 }
      )
    }

    const auth = 'Basic ' + Buffer.from(`${customerId}:${customerSecret}`).toString('base64')

    // START ACTION
    if (action === 'start') {
      if (!resourceId) {
        return NextResponse.json(
          { error: 'resourceId required for start' },
          { status: 400 }
        )
      }

      console.log('[Control Route] Starting recording with resourceId:', resourceId)

      // Generate token for recording bot if app certificate exists
      let token = null
      if (appCertificate) {
        const currentTime = Math.floor(Date.now() / 1000)
        const privilegeExpiredTs = currentTime + 3600 // 1 hour
        token = RtcTokenBuilder.buildTokenWithUid(
          appId,
          appCertificate,
          channel,
          parseInt(RECORDING_UID),
          RtcRole.PUBLISHER,
          privilegeExpiredTs,
          privilegeExpiredTs
        )
        console.log('[Control Route] Generated token for recording bot')
      }

      const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
      const safeChannel = channel.replace(/[^a-zA-Z0-9_]/g, '')
      const fileNamePrefix = ['recordings', `${safeChannel}`]

      console.log("Name prefix - >", fileNamePrefix)

      const startUrl = `https://api.agora.io/v1/apps/${appId}/cloud_recording/resourceid/${resourceId}/mode/mix/start`

      const startBody: any = {
        cname: channel,
        uid: RECORDING_UID, // Use consistent UID
        clientRequest: {
          ...(token && { token }), // Include token if generated
          recordingConfig: {
            streamTypes: 2, // Audio only
            channelType: 0, // Communication mode
            maxIdleTime: 30, // Stop if no user for 30s
            audioProfile: 1, // High quality audio
          },
          recordingFileConfig: {
            avFileType: ['hls', 'mp4'] // Record both HLS and MP4
          },
          storageConfig: {
            vendor: 11, // S3-compatible storage (Supabase)
            region: 0,
            bucket: process.env.AGORA_BUCKET_NAME,
            accessKey: process.env.AGORA_BUCKET_ACCESS_KEY,
            secretKey: process.env.AGORA_BUCKET_SECRET_KEY,
            fileNamePrefix,
            extensionParams: {
              endpoint: process.env.AGORA_BUCKET_ENDPOINT, // Supabase S3 endpoint
            },
          },
        },
      }

      console.log('[Control Route] Calling Agora start API...')
      console.log('[Control Route] Storage bucket:', process.env.AGORA_BUCKET_NAME)

      const response = await fetch(startUrl, {
        method: 'POST',
        headers: {
          Authorization: auth,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(startBody),
      })

      const data = await response.json()

      if (!response.ok) {
        console.error('[Control Route] Start failed:', JSON.stringify(data, null, 2))
        return NextResponse.json(data, { status: response.status })
      }

      console.log('[Control Route] Start success, SID:', data.sid)
      return NextResponse.json(data)
    }

    // STOP ACTION
    if (action === 'stop') {
      if (!resourceId || !sid) {
        return NextResponse.json(
          { error: 'resourceId and sid required for stop' },
          { status: 400 }
        )
      }

      console.log('[Control Route] Stopping recording, SID:', sid, 'ResourceId:', resourceId)

      const stopUrl = `https://api.agora.io/v1/apps/${appId}/cloud_recording/resourceid/${resourceId}/sid/${sid}/mode/mix/stop`

      const stopBody = {
        cname: channel,
        uid: RECORDING_UID, // MUST match the UID from start
        clientRequest: {},
      }

      console.log('[Control Route] Calling Agora stop API...')

      const response = await fetch(stopUrl, {
        method: 'POST',
        headers: {
          Authorization: auth,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(stopBody),
      })

      const data = await response.json()

      if (!response.ok) {
        console.error('[Control Route] Stop failed:', JSON.stringify(data, null, 2))
        return NextResponse.json(data, { status: response.status })
      }

      console.log('[Control Route] Stop success')
      return NextResponse.json(data)
    }

    return NextResponse.json(
      { error: 'Invalid action. Use "start" or "stop"' },
      { status: 400 }
    )
  } catch (error) {
    console.error('[Control Route] Unexpected error:', error)
    return NextResponse.json(
      { error: 'Server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    )
  }
}