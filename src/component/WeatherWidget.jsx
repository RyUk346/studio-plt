export default function WeatherWidget({
  temperature,
  maxTemperature,
  minTemperature,
  icon,
  label,
  loading,
  error,
}) {
  return (
    <div className="flex h-full min-w-30 flex-col items-center justify-center rounded-lg border border-white/10 bg-black/10 px-4 py-4 text-center backdrop-blur-md lp:min-w-25 lp:px-3">
      {loading ? (
        <>
          <div className="text-2xl lp:text-xl">🌡️</div>
          <div className="mt-1 text-lg font-semibold text-white lp:text-sm">
            --°
          </div>
          <div className="text-xs text-white/60">Loading</div>
        </>
      ) : error ? (
        <>
          <div className="text-2xl lp:text-xl">⚠️</div>
          <div className="mt-1 text-sm font-medium text-white/80">Weather</div>
          <div className="text-xs text-red-300">Unavailable</div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <div>
              <img
                src={icon}
                alt={label}
                className="h-18 w-18 object-contain -mt-3 lp:h-16 lp:w-16"
              />
            </div>

            <div className="">
              <div className="mt-1 text-3xl font-bold text-white text-left">
                {temperature}°C
              </div>
            </div>
            <div className="mt-1 text-sm font-semibold text-left text-white/70 text-right pl-3">
              <div className="text-white/60 ">{label}</div>
              {maxTemperature}° / {minTemperature}°
            </div>
          </div>
        </>
      )}
    </div>
  );
}
