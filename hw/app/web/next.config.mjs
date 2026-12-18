/** @type {import('next').NextConfig} */
const config = {
  output: 'standalone',
  serverExternalPackages: ['pg'],
  experimental: { cpus: 2 },
}
export default config
