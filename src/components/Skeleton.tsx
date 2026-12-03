import { motion } from "motion/react";

export function SkeletonCard({ className = "" }: { className?: string }) {
  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-zinc-900/50 border border-zinc-800/60 ${className}`}
    >
      <div className="absolute inset-0 animate-shimmer opacity-30" />
      <div className="relative p-6 space-y-4">
        <div className="h-3 w-24 rounded animate-shimmer" />
        <div className="h-8 w-32 rounded animate-shimmer" />
        <div className="flex gap-3">
          <div className="h-3 w-20 rounded animate-shimmer" />
          <div className="h-3 w-16 rounded animate-shimmer" />
        </div>
      </div>
    </div>
  );
}

export function SkeletonIncident() {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-zinc-900/50 border border-zinc-800/60">
      <div className="absolute inset-0 animate-shimmer opacity-30" />
      <div className="relative p-6 space-y-4">
        <div className="flex gap-2">
          <div className="h-4 w-28 rounded animate-shimmer" />
          <div className="h-4 w-32 rounded animate-shimmer" />
        </div>
        <div className="h-7 w-3/4 rounded animate-shimmer" />
        <div className="flex gap-6">
          <div className="h-3 w-24 rounded animate-shimmer" />
          <div className="h-3 w-24 rounded animate-shimmer" />
        </div>
        <div className="flex justify-end">
          <div className="h-8 w-28 rounded-lg animate-shimmer" />
        </div>
      </div>
    </div>
  );
}

export function SkeletonChart() {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-zinc-900/40 border border-zinc-800/60 p-6">
      <div className="absolute inset-0 animate-shimmer opacity-20" />
      <div className="relative space-y-5">
        <div className="h-3 w-48 rounded animate-shimmer" />
        <div className="h-56 w-full rounded animate-shimmer" />
      </div>
    </div>
  );
}

export function SkeletonRow() {
  return (
    <div className="relative overflow-hidden flex items-center gap-4 py-4 px-5 border-b border-zinc-800/30">
      <div className="absolute inset-0 animate-shimmer opacity-20" />
      <div className="relative h-4 w-8 rounded animate-shimmer" />
      <div className="relative h-4 w-32 rounded animate-shimmer" />
      <div className="relative ml-auto h-6 w-12 rounded-lg animate-shimmer" />
      <div className="relative ml-auto h-6 w-12 rounded-lg animate-shimmer" />
    </div>
  );
}