import Link from 'next/link';
import { LogoutButton } from '@/components/logout-button';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-3">
          <Link href="/dashboard" className="text-lg font-bold text-teal-700">
            Atlease
          </Link>
          <nav className="flex flex-wrap gap-4 text-sm font-medium text-slate-600">
            <Link href="/dashboard" className="hover:text-slate-900">
              Overview
            </Link>
            <Link href="/dashboard/students" className="hover:text-slate-900">
              Students
            </Link>
            <Link href="/dashboard/collections" className="hover:text-slate-900">
              Collections
            </Link>
            <Link href="/dashboard/upi" className="hover:text-slate-900">
              UPI payments
            </Link>
          </nav>
          <div className="ml-auto">
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">{children}</main>
    </div>
  );
}
