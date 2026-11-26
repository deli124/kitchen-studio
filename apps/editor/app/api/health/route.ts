export function GET() {
  return Response.json({
    status: 'ok',
    app: 'editor',
    version: process.env.PASCAL_RUNTIME_VERSION ?? null,
    // Which build of Kitchen Studio this is: the commit and the minute, set by deploy/build.sh.
    build: process.env.NEXT_PUBLIC_KS_BUILD ?? null,
    instanceId: process.env.PASCAL_INSTANCE_ID ?? null,
    timestamp: new Date().toISOString(),
  })
}
