import Image from 'next/image';

export function AdminBrand() {
  return (
    <div className="flex items-center gap-2.5 text-white">
      <Image src="/logo-white.png" alt="" width={22} height={26} priority />
      <span className="text-xl font-extrabold tracking-tight">at<span className="text-[#FCD34D]">Lease</span></span>
      <span className="border-l border-white/25 pl-3 text-sm font-medium text-white/80">Admin</span>
    </div>
  );
}
