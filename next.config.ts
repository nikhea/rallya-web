import { withAui } from "@assistant-ui/next"
import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // Allow LAN access to dev resources (HMR) when opening the app via the
  // machine's network IP (e.g. http://192.168.1.177:3000) from another device.
  allowedDevOrigins: ["192.168.1.177"],
}

export default withAui(nextConfig)
