import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'AURA CALCULATOR — The Friend-Group Judgement Engine', description: 'The world does not need it. Your friends group does.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
