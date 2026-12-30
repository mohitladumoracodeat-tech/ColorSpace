import { Inter, Plus_Jakarta_Sans } from 'next/font/google'
import './globals.css'

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
})

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-plus-jakarta-sans',
  display: 'swap',
})

export const metadata = {
  title: 'ColorSpace — Paint Color Visualizer Demo',
  description:
    'Interactive single-page Interior & Exterior Paint Color Visualizer with AI surface detection, 3D room preview, and smart color combinations.',
}

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${inter.variable} ${plusJakartaSans.variable}`}>
      <body className="bg-[#FAF8F4] text-[#2A2D2B] antialiased">
        {children}
      </body>
    </html>
  )
}
