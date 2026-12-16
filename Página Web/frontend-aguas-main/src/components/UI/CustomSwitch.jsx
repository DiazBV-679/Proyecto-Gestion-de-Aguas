/**
 * Interruptor accesible. Antes envolvía al Switch de MUI (con Emotion), que
 * arrastraba ~20 % del bundle para este único control. Es un checkbox nativo con
 * role="switch": el teclado (Espacio) y los lectores de pantalla lo manejan sin
 * código extra.
 *
 * Mantiene la API anterior: `checked`, `onChange(evento)` e `inputProps`
 * (por ejemplo `aria-label`).
 */
export const CustomSwitch = ({ checked, onChange, disabled, inputProps = {} }) => (
  <label
    className={`relative inline-flex h-7 w-[46px] shrink-0 items-center ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}
      before:absolute before:-inset-2 before:content-['']`}
  >
    <input
      type="checkbox"
      role="switch"
      className="peer sr-only"
      checked={!!checked}
      onChange={onChange}
      disabled={disabled}
      {...inputProps}
    />
    {/* pista */}
    <span
      aria-hidden="true"
      className="absolute inset-0 rounded-full bg-slate-300 transition-colors duration-[260ms] motion-reduce:transition-none
        peer-checked:bg-cyan-600 peer-focus-visible:ring-2 peer-focus-visible:ring-cyan-500 peer-focus-visible:ring-offset-2"
    />
    {/* pulgar */}
    <span
      aria-hidden="true"
      className="absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform duration-[260ms]
        ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none
        peer-checked:translate-x-[18px] peer-checked:shadow-[0_2px_6px_rgba(2,132,199,.45)] peer-active:scale-95"
    />
  </label>
);
