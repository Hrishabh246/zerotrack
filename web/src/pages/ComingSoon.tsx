import { motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';

export default function ComingSoon({ step, title }: { step: number; title: string }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 26 }}
    >
      <div className="card mx-auto mt-[7vh] max-w-md p-8 text-center">
        <motion.div
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 240, damping: 18, delay: 0.1 }}
          className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-em/12 text-em"
        >
          <Sparkles size={26} />
        </motion.div>
        <h2 className="mt-4 text-lg font-semibold">{title}</h2>
        <p className="mt-2 text-[13.5px] leading-relaxed text-mut">
          This screen is built in <b className="text-ink">Step {step}</b> of our plan — coming next, once the
          current step has your sign-off. The shell, theme and period engine behind it are already live.
        </p>
      </div>
    </motion.section>
  );
}
