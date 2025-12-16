
import { NextResponse } from 'next/server'

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const channel = body.channel
    const resourceId = body.resourceId
    const sid = body.sid
    if (!channel || !resourceId || !sid) return NextResponse.json({ error: 'channel, resourceId, sid required' }, { status: 400 })
    
    const appId = process.env.AGORA_APP_ID
    const customerId = process.env.AGORA_CUSTOMER_ID
    const customerSecret = process.env.AGORA_CUSTOMER_SECRET
    if (!appId || !customerId || !customerSecret) {
      return NextResponse.json({ error: 'AGORA_APP_ID, AGORA_CUSTOMER_ID and AGORA_CUSTOMER_SECRET required' }, { status: 500 })
    }

    const stopRes = await fetch(`https://api.agora.io/v1/apps/${appId}/cloud_recording/resourceid/${resourceId}/sid/${sid}/mode/mix/stop`, {
      method: 'POST',
      headers: {
        'Authorization': 'Basic ' + Buffer.from(customerId + ':' + customerSecret).toString('base64'),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        cname: channel,
        uid: '1',
        clientRequest: {}
      })
    })

    const data = await stopRes.json()
    if (!stopRes.ok) return NextResponse.json(data, { status: stopRes.status })
    return NextResponse.json(data)
  } catch (err: any) {
    console.error('stop error', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
