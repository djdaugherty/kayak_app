"use client";

import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Sun,
} from "lucide-react";

interface WeatherIconProps {
  code: number;
  size?: number;
}

export function WeatherIcon({ code, size = 16 }: WeatherIconProps) {
  if (code === 0) return <Sun size={size} aria-hidden="true" />;
  if (code === 1 || code === 2) return <CloudSun size={size} aria-hidden="true" />;
  if (code === 3) return <Cloud size={size} aria-hidden="true" />;
  if (code === 45 || code === 48) return <CloudFog size={size} aria-hidden="true" />;
  if (code >= 51 && code <= 57) return <CloudDrizzle size={size} aria-hidden="true" />;
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    return <CloudRain size={size} aria-hidden="true" />;
  }
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) {
    return <CloudSnow size={size} aria-hidden="true" />;
  }
  if (code >= 95) return <CloudLightning size={size} aria-hidden="true" />;
  return <Cloud size={size} aria-hidden="true" />;
}
