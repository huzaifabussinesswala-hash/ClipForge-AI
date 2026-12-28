/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: { serverComponentsExternalPackages: ["@ffmpeg/ffmpeg"] }
};
export default nextConfig;