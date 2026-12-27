// What the low clouds leave of the sun, or of the moon by night: the light function of both. The moving shade of a cloud on a hill, and no sun at all under a closed sky.
// SunWay.w: strength of both lights against the truth, less than 1 once the gaps in the clouds are small.
bool Day = SunLow.g > MoonUp.w;
return saturate(C.Shade(Noise, NoiseSampler, Billows, BillowsSampler, Position, Day ? SunWay.xyz : MoonWay.xyz, Cover, Drift.xy) / SunWay.w);
