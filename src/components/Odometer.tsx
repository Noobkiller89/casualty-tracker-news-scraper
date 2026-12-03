import { type Key } from "react";
import { motion, AnimatePresence } from "motion/react";
import { useEffect, useRef, useState } from "react";

interface RollingDigitProps {
  digit: string;
  prevDigit: string;
  key?: Key;
}

function RollingDigit({ digit, prevDigit }: RollingDigitProps) {
  if (digit === prevDigit) {
    return (
      <div className="w-14 h-20 md:w-18 md:h-24 bg-gradient-to-b from-red-600 to-red-700 flex items-center justify-center rounded-xl shadow-2xl shadow-red-600/30 border border-red-500/20">
        <span className="text-white text-4xl md:text-5xl font-black font-mono tracking-tighter">
          {digit}
        </span>
      </div>
    );
  }

  return (
    <div className="w-14 h-20 md:w-18 md:h-24 bg-gradient-to-b from-red-600 to-red-700 flex items-center justify-center rounded-xl shadow-2xl shadow-red-600/30 border border-red-500/20 overflow-hidden">
      <motion.span
        key={digit}
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: -40, opacity: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
        className="text-white text-4xl md:text-5xl font-black font-mono tracking-tighter absolute"
      >
        {digit}
      </motion.span>
    </div>
  );
}

export default function Odometer({ value, label }: { value: number; label: string }) {
  const prevDigitsRef = useRef<string[]>([]);
  const targetDigits = String(value).padStart(3, "0").split("");
  const prevDigits = prevDigitsRef.current;

  const digitsToRender = targetDigits.map((digit, i) => {
    const aligned = [];
    if (prevDigits.length < targetDigits.length) {
      for (let j = 0; j < targetDigits.length - prevDigits.length; j++) aligned.push("0");
    }

    return { digit, key: `${i}-${digit}` };
  });

  useEffect(() => {
    prevDigitsRef.current = targetDigits;
  });

  return (
    <div className="flex flex-col items-center">
      <motion.div
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 200, damping: 20 }}
        className="flex gap-2 md:gap-3"
      >
        {targetDigits.map((digit, i) => (
          <RollingDigit key={`${i}-${digit}`} digit={digit} prevDigit={prevDigits[i] || ""} />
        ))}
      </motion.div>
      <motion.span
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="mt-5 text-zinc-400 font-bold uppercase tracking-[0.2em] text-xs md:text-sm text-center"
      >
        {label}
      </motion.span>
    </div>
  );
}