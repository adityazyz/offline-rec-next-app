
import { NextResponse } from 'next/server'

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const channelName = body.channelName
    let uid = body.uid ?? 0

    if (!channelName) {
      return NextResponse.json({ error: 'channelName required' }, { status: 400 })
    }

    const appId = process.env.AGORA_APP_ID
    const appCertificate = process.env.AGORA_APP_CERTIFICATE
    if (!appId || !appCertificate) {
      return NextResponse.json({ error: 'AGORA_APP_ID and AGORA_APP_CERTIFICATE required' }, { status: 500 })
    }

    let RtcTokenBuilder: any = null
    let RtcRole: any = null
    try {
      ;({ RtcTokenBuilder, RtcRole } = require('agora-token'))
    } catch (e) {
      try {
        ;({ RtcTokenBuilder, RtcRole } = require('agora-access-token'))
      } catch (err) {
        return NextResponse.json({ error: 'token package not installed on server' }, { status: 500 })
      }
    }

    const _uid = uid || Math.floor(Math.random() * 100000)
    const expireSeconds = 24 * 60 * 60
    const currentTs = Math.floor(Date.now() / 1000)
    const privilegeExpireTs = currentTs + expireSeconds

    const role = RtcRole.PUBLISHER || RtcRole.Role_PUBLISHER || 1
    const token = RtcTokenBuilder.buildTokenWithUid(appId, appCertificate, channelName, _uid, role, privilegeExpireTs)

    return NextResponse.json({ token, appId, uid: _uid })
  } catch (err: any) {
    console.error('token route error', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
