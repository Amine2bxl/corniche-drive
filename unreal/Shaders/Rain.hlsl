// Rain around the eye: always the same drops, in a box that the wind and the way of the eye move through. Signals: how far they have moved against the eye, as a share of the box, and how many are shown. Signals2: their speed
// against the eye in m/s, and the seconds that one picture lasts. Signals3: the middle of the car against the eye, and its heading. Signals4: the mouth of a tunnel, as a plane that is positive in the open.
const float Box = 15.0;
float2 Corner = UV0 * 2.0 - 1.0;
float3 Start = Local - float3(Corner * 0.005, 0.0);
float3 Middle = (frac(Start / Box + 0.5 + Signals.xyz) - 0.5) * Box;

float3 Way = Signals2.xyz * Signals2.w, Sight = Middle / max(length(Middle), 0.01);
float3 Side = cross(Sight, Way);
// Thinner than a pixel, a drop is drawn a little wider, and paler (Drop.hlsl).
float Wide = max(0.0012, 0.0009 * length(Middle));
float3 Point = Middle + 0.5 * Corner.x * Way + Corner.y * Wide * Side / max(length(Side), 1e-5);

// Neither in the car nor in the tunnel.
float2 Ahead = float2(cos(Signals3.w), sin(Signals3.w));
float3 Seen = Middle - Signals3.xyz;
Seen = float3(dot(Seen.xy, Ahead), dot(Seen.xy, float2(-Ahead.y, Ahead.x)), Seen.z);
bool Hidden = UV1.x > Signals.w || all(abs(Seen) < float3(2.55, 1.08, 0.80)) || dot(Signals4.xyz, Middle) + Signals4.w < 0.0;
return ((Hidden ? Middle : Point) - Local) * 100.0;
