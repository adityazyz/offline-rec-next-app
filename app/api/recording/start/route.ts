// app/api/recording/start/route.ts  (or page.tsx if you're using pages/api)

import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const channel = body.channel?.trim();
    const resourceId = body.resourceId?.trim();

    if (!channel || !resourceId) {
      return NextResponse.json(
        { error: 'channel and resourceId are required' },
        { status: 400 }
      );
    }

    const appId = process.env.AGORA_APP_ID;
    const customerId = process.env.AGORA_CUSTOMER_ID;
    const customerSecret = process.env.AGORA_CUSTOMER_SECRET;

    if (!appId || !customerId || !customerSecret) {
      return NextResponse.json(
        { error: 'Agora credentials are missing in environment variables' },
        { status: 500 }
      );
    }

    // ──────────────────────────────────────────────────────────────
    // Generate a safe, unique fileNamePrefix using timestamp + channel
    // ──────────────────────────────────────────────────────────────
    const now = new Date();
    const timestamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-'); // e.g. 2025-12-08T14-30-22
    const safeChannel = channel.replace(/[^a-zA-Z0-9_-]/g, '_'); // sanitize just in case

    // const fileNamePrefix = ['recordings', `${timestamp}_${safeChannel}`];
    const fileNamePrefix = ['recordings', `yooooo3`]; // ← for testing only, to keep overwriting same file


    // Resulting files in your bucket:
    // recordings/2025-12-08T14-30-22_room-1/xxx.m3u8
    // recordings/2025-12-08T14-30-22_room-1/xxx_0.mp4 etc.

    const startRes = await fetch(
      `https://api.agora.io/v1/apps/${appId}/cloud_recording/resourceid/${resourceId}/mode/mix/start`,
      {
        method: 'POST',
        headers: {
          Authorization:
            'Basic ' + Buffer.from(`${customerId}:${customerSecret}`).toString('base64'),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          cname: channel,
          uid: '1', // Agora recorder UID (can be any string ≤ 17 digits)
          clientRequest: {
            recordingConfig: {
              maxIdleTime: 60,
              streamTypes: 2,        // 2 = audio + video (use 0 for audio only, 1 for video only)
              audioProfile: 1,       // 0 = 32kHz, 1 = 48kHz, 2 = high quality
              channelType: 0,        // 0 = communication, 1 = live streaming
              transcodingConfig: {
                width: 640,
                height: 360,
                fps: 15,
                bitrate: 500,
                mixedVideoLayout: 1, // 1 = best fit (recommended)
              },
            },
            storageConfig: {
              vendor: 1,             // 0 = AWS S3, 1 = Alibaba OSS, 2 = Qiniu, etc.
              region: 0,             // depends on your bucket region
              bucket: process.env.AGORA_BUCKET_NAME,
              accessKey: process.env.AGORA_BUCKET_ACCESS_KEY,
              secretKey: process.env.AGORA_BUCKET_SECRET_KEY,
              fileNamePrefix,        // ← This is the safe, timestamped prefix
            },
          },
        }),
      }
    );

    const data = await startRes.json();

    if (!startRes.ok) {
      console.error('[Agora Start Recording] Failed:', data);
      return NextResponse.json(
        {
          cname: channel,
          uid: '1',
          code: data.code || startRes.status,
          reason: data.reason || 'Unknown error from Agora',
        },
        { status: startRes.status }
      );
    }

    console.log('[Agora Start Recording] Success:', data);
    return NextResponse.json(data);
  } catch (err: any) {
    console.error('Unexpected error in /api/recording/start:', err);
    return NextResponse.json(
      { error: 'Internal server error', details: String(err) },
      { status: 500 }
    );
  }
}