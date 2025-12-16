// app/api/recording/acquire/route.ts
import { NextRequest, NextResponse } from 'next/server'

// Disable ALL caching
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const revalidate = 0
export const fetchCache = 'force-no-store'

// CRITICAL: This UID must match the one used in control route
const RECORDING_UID = '999'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { channel } = body

    if (!channel) {
      return NextResponse.json(
        { error: 'channel is required' },
        { status: 400 }
      )
    }

    console.log('[Acquire] Requesting for channel:', channel)

    const appId = process.env.AGORA_APP_ID
    const customerId = process.env.AGORA_CUSTOMER_ID
    const customerSecret = process.env.AGORA_CUSTOMER_SECRET

    if (!appId || !customerId || !customerSecret) {
      console.error('[Acquire] Missing credentials')
      return NextResponse.json(
        { error: 'Agora credentials missing' },
        { status: 500 }
      )
    }

    console.log('[Acquire] Using AppID:', appId)
    console.log('[Acquire] Using CustomerID:', customerId)

    const auth = 'Basic ' + Buffer.from(`${customerId}:${customerSecret}`).toString('base64')

    const acquireBody = {
      cname: channel,
      uid: RECORDING_UID, // MUST match control route UID
      clientRequest: {
        resourceExpiredHour: 24,
        scene: 0,
      },
    }

    console.log('[Acquire] Request body:', JSON.stringify(acquireBody, null, 2))

    const url = `https://api.agora.io/v1/apps/${appId}/cloud_recording/acquire`
    console.log('[Acquire] Calling:', url)

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': auth,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(acquireBody),
      signal: AbortSignal.timeout(15000), // 15 second timeout
    })

    const data = await response.json()

    if (!response.ok) {
      console.error('[Acquire] Failed with status:', response.status)
      console.error('[Acquire] Response:', JSON.stringify(data, null, 2))
      return NextResponse.json(data, { status: response.status })
    }

    console.log('[Acquire] Success! ResourceId:', data.resourceId)
    return NextResponse.json(data)
  } catch (error: any) {
    console.error('[Acquire] Error:', error)
    console.error('[Acquire] Error details:', {
      message: error.message,
      cause: error.cause,
      code: error.code,
    })
    
    return NextResponse.json(
      { 
        error: 'Acquire failed', 
        details: error.message,
        code: error.code,
      },
      { status: 500 }
    )
  }
}