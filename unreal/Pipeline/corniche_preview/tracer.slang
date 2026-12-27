// Path tracer for check pictures. __main__.py puts the materials in front of this file: struct In, struct Out and Shade().

struct Point { float px, py, pz, nx, ny, nz, u0, v0, u1, v1; uint colour; };
struct Record { uint firstIndex, firstPoint, firstFace, photo; float red, green, blue, chance; float4 signals, signals2; };
struct Lamp { float3 place; float power; float3 colour; float spread; };

RaytracingAccelerationStructure world;
StructuredBuffer<Point, ScalarDataLayout> points;
StructuredBuffer<uint> indices;
StructuredBuffer<uint> faces;
StructuredBuffer<Record, ScalarDataLayout> records;
StructuredBuffer<Lamp, ScalarDataLayout> lamps;
Texture2D<float4> airMap, domeMap, veilAdded, veilThrough;
SamplerState skyTaps;
RWTexture2D<float4> light, albedo, facing;

struct View { float3 eye, right, up, ahead, sun, sunLight, sunDisk, around, grey; float2 size; float tangent, sunSize, open, fog, ceiling; uint frame, bounces, lampCount, truth; float4 street; float4 weather; float time; float4 wind; float3 centre; float4 dents[24], heavens[9]; };
static const uint SOLID = 1, GLASS = 2, AIR = 4;		// groups of placements: light passes through all but the first one
static const uint HANGS = 0xffffffff;					// instead of the number of a photograph: a rectangle of smoke, spray, rubber or light
ConstantBuffer<View> view;

struct Chance
{
	uint state;
	[mutating] float next() { state = state * 747796405u + 2891336453u; uint w = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u; return float((w >> 22u) ^ w) * 2.3283064e-10; }
	[mutating] float2 pair() { return float2(next(), next()); }
};

/** Pictures of the whole sky: across from east by south, down from the zenith, finest at the horizon. */
float2 onDome(float3 d)
{
	const float high = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963;
	return float2(frac(atan2(d.z, d.x) / 6.2831853), 0.5 - 0.5 * sign(high) * sqrt(abs(high)));
}

void behold(inout In input)
{
	input.Around = view.around;
	input.SunWay = view.heavens[0]; input.MoonWay = view.heavens[1]; input.MoonUp = view.heavens[2]; input.Pole = view.heavens[3]; input.Spring = view.heavens[4];
	input.SunHigh = view.heavens[5]; input.SunLow = view.heavens[6]; input.Drift = view.heavens[7]; input.Cover = view.heavens[8];
}

/** The dome, by the material of the game. `wide`: angle that one pixel covers. */
float3 heaven(float3 from, float3 d, float wide, float chance)
{
	In input = {};
	Out o = {};
	behold(input);
	const float3 side = normalize(cross(d, abs(d.y) < 0.9 ? float3(0, 1, 0) : float3(1, 0, 0)));
	input.ToEye = -d.xzy;
	input.PositionX = side.xzy * (200000.0 * wide);
	input.Time = view.time + 0.37 * chance;
	input.Weather = view.weather;
	input.Eye = (from + view.centre).xzy;
	input.Air = airMap.SampleLevel(skyTaps, onDome(d), 0).rgb;
	input.Disk = view.sunDisk * smoothstep(view.sunSize + 0.5 * wide, view.sunSize - 0.5 * wide, length(d - view.sun));
	Shade(SKY, 0, input, o);
	return o.Base;
}

/** Share of the sun that the clouds let through to a place: the light function of the game. */
float clear(float3 where)
{
	In input = {};
	Out o = {};
	behold(input);
	input.Position = (where + view.centre).xzy;
	Shade(SHADE, 0, input, o);
	return o.Base.x;
}

/** Rain and mist between a place and another, thinning out up to the base of the clouds: share of the light that comes through. */
float misty(float height, float up, float far)
{
	const float slope = up / view.ceiling, k = far * slope;
	return exp(-view.fog * exp(-(height + view.centre.y) / view.ceiling) * (abs(k) < 1e-4 ? far : (1.0 - exp(-clamp(k, -30.0, 30.0))) / slope));
}

void around(float3 n, out float3 a, out float3 b)
{
	const float s = n.z >= 0.0 ? 1.0 : -1.0, k = -1.0 / (s + n.z), m = n.x * n.y * k;
	a = float3(1.0 + s * n.x * n.x * k, s * m, -s * n.x);
	b = float3(m, s + n.y * n.y * k, -n.y);
}

float3 onCosine(float3 n, float2 u)
{
	float3 a, b;
	around(n, a, b);
	const float r = sqrt(u.x), t = 6.2831853 * u.y;
	return normalize(a * (r * cos(t)) + b * (r * sin(t)) + n * sqrt(max(1.0 - u.x, 0.0)));
}

/** Half vector of the visible facets (Heitz 2018). */
float3 onFacets(float3 v, float3 n, float alpha, float2 u)
{
	float3 a, b;
	around(n, a, b);
	const float3 local = float3(dot(v, a), dot(v, b), max(dot(v, n), 1e-4));
	const float3 h = normalize(float3(alpha * local.xy, local.z));
	const float l = dot(h.xy, h.xy);
	const float3 t1 = l > 0.0 ? float3(-h.y, h.x, 0.0) / sqrt(l) : float3(1.0, 0.0, 0.0), t2 = cross(h, t1);
	const float r = sqrt(u.x), p = 6.2831853 * u.y, x = r * cos(p), s = 0.5 * (1.0 + h.z);
	const float y = (1.0 - s) * sqrt(1.0 - x * x) + s * r * sin(p);
	const float3 q = x * t1 + y * t2 + sqrt(max(0.0, 1.0 - x * x - y * y)) * h;
	const float3 m = normalize(float3(alpha * q.xy, max(0.0, q.z)));
	return normalize(a * m.x + b * m.y + n * m.z);
}

float shadowed(float cosine, float alpha) { return 2.0 * cosine / (cosine + sqrt(alpha * alpha + (1.0 - alpha * alpha) * cosine * cosine)); }

float3 respond(float3 v, float3 l, float3 n, float3 base, float3 f0, float alpha, float metal)
{
	const float nl = saturate(dot(n, l)), nv = max(abs(dot(n, v)), 1e-3);
	if (nl <= 0.0) return 0.0;
	const float3 h = normalize(v + l);
	const float nh = saturate(dot(n, h)), vh = saturate(dot(v, h)), d = nh * nh * (alpha * alpha - 1.0) + 1.0;
	const float3 f = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
	return nl * (base * (1.0 - metal) * (1.0 - f) / 3.1415927 + f * (alpha * alpha / (3.1415927 * d * d)) * shadowed(nl, alpha) * shadowed(nv, alpha) / (4.0 * nl * nv));
}

bool open(float3 from, float3 toward, float far)
{
	RayQuery<RAY_FLAG_ACCEPT_FIRST_HIT_AND_END_SEARCH | RAY_FLAG_FORCE_OPAQUE> query;
	RayDesc ray = { from, 0.0, toward, far };
	query.TraceRayInline(world, RAY_FLAG_NONE, SOLID, ray);
	query.Proceed();
	return query.CommittedStatus() == COMMITTED_NOTHING;
}

/** Light of the sun, or by night of the moon, that gets to a place. */
float3 sunAt(float3 from, float3 toward)
{
	return any(view.sunLight > 0.0) && open(from, toward, 60000.0) ? view.sunLight * clear(from) : 0.0;
}

/** One light of the streets out of those that reach a place: the way to it, how far it is, and what all of them together give. In the picture of the game only those near the eye are real, and Lamps.hlsl adds the others. */
bool lampBy(float3 from, inout Chance dice, out float3 l, out float d, out float3 gives)
{
	FCorniche C;
	const float3 here = (from + view.centre).xzy;
	const int2 list = C.LampsAt(maps[LISTS], here.xy);
	l = 0.0; d = 0.0; gives = 0.0;
	if (list.x == 0) return false;
	const FCorniche::FLamp one = C.Lamp(maps[LISTS], here.xy, list.y + min(int(dice.next() * list.x), list.x - 1));
	const float3 way = one.Place - here;
	const float square = max(dot(way, way), 0.25);
	d = sqrt(square);
	l = (way / d).xzy;
	const float on = (one.Always > 0.5 ? 1.0 : view.street.y) * (view.truth > 0 ? 1.0 : C.LampReal(one, (view.eye + view.centre).xzy, view.street.x));
	gives = one.Colour * (one.Candelas * C.LampCone(one, way.z / d) * C.LampEnd(one, square) * on * list.x / square);
	return any(gives > 0.0);
}

float schlick(float cosine) { return pow(1.0 - saturate(cosine), 5.0); }

/** Light from one direction on a surface with or without lacquer. */
float3 answer(Out o, float3 v, float3 l, float3 n, float3 under, float3 base, float3 f0, float alpha, float least)
{
	if (o.Coat <= 0.0) return respond(v, l, n, base, f0, max(alpha, least), o.Metallic);
	const float top = (0.04 + 0.96 * schlick(dot(n, v))) * o.Coat;
	return respond(v, l, n, 0.0, 0.04, max(o.CoatRough * o.CoatRough, least), 0.0) * o.Coat + (1.0 - top) * respond(v, l, under, base, f0, max(alpha, least), o.Metallic);
}

float3 unpackPoint(Point p) { return float3(p.px, p.py, p.pz); }

[shader("compute")]
[numthreads(8, 8, 1)]
void Trace(uint3 id : SV_DispatchThreadID)
{
	if (any(float2(id.xy) >= view.size)) return;
	Chance dice = { (id.x * 1973u + id.y * 9277u + view.frame * 26699u) | 1u };
	dice.next();
	const float2 at = (float2(id.xy) + dice.pair()) / view.size * 2.0 - 1.0;
	float3 from = view.eye, toward = normalize(view.ahead + view.right * (at.x * view.tangent) - view.up * (at.y * view.tangent * view.size.y / view.size.x));
	float3 total = 0.0, share = 1.0;
	float wander = 0.0, travelled = 0.0;
	bool seen = false;
	uint bounce = 0, crossed = 0, passed = 0;
	while (bounce <= view.bounces)
	{
		RayQuery<RAY_FLAG_FORCE_OPAQUE> query;
		RayDesc ray = { from, 0.0, toward, 150000.0 };
		query.TraceRayInline(world, RAY_FLAG_NONE, 0xff, ray);
		query.Proceed();
		const bool hit = query.CommittedStatus() == COMMITTED_TRIANGLE_HIT;
		const float far = hit ? query.CommittedRayT() : 60000.0;
		const float3 before = share;
		if (!hit)
		{
			const float thin = misty(from.y, max(toward.y, 0.002), 1e6);
			const float3 above = normalize(float3(toward.x, max(toward.y, 0.0005), toward.z));
			total += share * (1.0 - thin) * view.grey;
			total += share * thin * (wander > 0.1 ? domeMap.SampleLevel(skyTaps, onDome(above), 0).rgb : heaven(from, above, 2.0 * view.tangent / view.size.x, dice.next()));
			if (!seen) { albedo[id.xy] += 1.0; facing[id.xy] += float4(0, 0, 0, 1); }
			break;
		}

		if (far > 100.0)
		{
			// Blue distance: what the air adds on the way, and what it takes. Under clouds there is less of it, and the mist takes its place.
			const float2 way = float2(frac(atan2(toward.z, toward.x) / 6.2831853), (sqrt(far * view.open / 150000.0) * 64.0 + 0.5) / 65.0);
			total += share * veilAdded.SampleLevel(skyTaps, way, 0).rgb;
			share *= veilThrough.SampleLevel(skyTaps, way, 0).rgb;
		}
		if (far > 5.0)
		{
			const float thin = misty(from.y, toward.y, far);
			total += share * (1.0 - thin) * view.grey;
			share *= thin;
		}

		In input = {};
		Out o = {};
		o.Base = 0.5; o.Normal = float3(0, 0, 1); o.Roughness = 0.5; o.Specular = 0.5; o.Occlusion = 1.0;
		float3 where, plain, n, under;
		uint matter;
		{
			const Record r = records[query.CommittedInstanceID()];
			const uint face = query.CommittedPrimitiveIndex(), first = r.firstIndex + 3 * face;
			const Point a = points[r.firstPoint + indices[first]], b = points[r.firstPoint + indices[first + 1]], c = points[r.firstPoint + indices[first + 2]];
			const float2 bc = query.CommittedTriangleBarycentrics();
			const float3 weight = float3(1.0 - bc.x - bc.y, bc);
			const float3x4 out34 = query.CommittedObjectToWorld3x4();
			const float3 pa = unpackPoint(a), pb = unpackPoint(b), pc = unpackPoint(c);
			where = from + toward * far;
			plain = normalize(mul((float3x3)out34, cross(pb - pa, pc - pa)));
			const float3 na = float3(a.nx, a.ny, a.nz), nb = float3(b.nx, b.ny, b.nz), nc = float3(c.nx, c.ny, c.nz);
			n = normalize(mul((float3x3)out34, na * weight.x + nb * weight.y + nc * weight.z));
			input.Facing = 1.0;
			if (dot(plain, toward) > 0.0) { plain = -plain; n = -n; input.Facing = -1.0; }
			if (dot(n, plain) < 0.05) n = plain;
			const float2 ua = float2(a.u0, a.v0), ub = float2(b.u0, b.v0), uc = float2(c.u0, c.v0);
			input.UV0 = ua * weight.x + ub * weight.y + uc * weight.z;
			input.UV1 = float2(a.u1, a.v1) * weight.x + float2(b.u1, b.v1) * weight.y + float2(c.u1, c.v1) * weight.z;
			const float4 ca = float4(a.colour & 255, (a.colour >> 8) & 255, (a.colour >> 16) & 255, a.colour >> 24), cb = float4(b.colour & 255, (b.colour >> 8) & 255, (b.colour >> 16) & 255, b.colour >> 24), cc = float4(c.colour & 255, (c.colour >> 8) & 255, (c.colour >> 16) & 255, c.colour >> 24);
			input.Paint = (ca * weight.x + cb * weight.y + cc * weight.z) / 255.0;
			input.Tint = float4(r.red, r.green, r.blue, r.chance);
			// What one pixel covers on the surface, and on its texture.
			const float3 e1 = mul((float3x3)out34, pb - pa), e2 = mul((float3x3)out34, pc - pa);
			float3 wideX, wideY;
			if (bounce == 0)
			{
				const float3 straight = toward / dot(toward, view.ahead), stepX = view.right * (1.4 * view.tangent / view.size.x), stepY = -view.up * (1.4 * view.tangent / view.size.x);
				const float way = (travelled + far) * dot(toward, view.ahead), slope = min(dot(straight, plain), -1e-3);
				wideX = way * (stepX - straight * (dot(stepX, plain) / slope));
				wideY = way * (stepY - straight * (dot(stepY, plain) / slope));
			}
			else
			{
				around(plain, wideX, wideY);
				wideX *= 0.03 * far;
				wideY *= 0.03 * far;
			}
			const float d00 = dot(e1, e1), d01 = dot(e1, e2), d11 = dot(e2, e2), whole = max(d00 * d11 - d01 * d01, 1e-20);
			const float2 px = float2(dot(wideX, e1), dot(wideX, e2)), py = float2(dot(wideY, e1), dot(wideY, e2));
			input.UV0X = ((ub - ua) * (d11 * px.x - d01 * px.y) + (uc - ua) * (d00 * px.y - d01 * px.x)) / whole;
			input.UV0Y = ((ub - ua) * (d11 * py.x - d01 * py.y) + (uc - ua) * (d00 * py.y - d01 * py.x)) / whole;
			// Unreal's axes: x east, y south, z up.
			input.Position = (where + view.centre).xzy;
			input.Eye = (view.eye + view.centre).xzy;
			input.Lamps = view.street;
			input.PositionX = wideX.xzy;
			input.PositionY = wideY.xzy;
			input.VertexNormal = n.xzy;
			input.ToEye = -toward.xzy;
			input.Depth = bounce == 0 ? (travelled + far) * dot(toward, view.ahead) : max(far, 30.0);
			input.Time = view.time;
			input.Weather = view.weather;
			input.Wind = view.wind;
			// Meshes have x forwards, y up, z to the right; Unreal x forwards, y to the right, z up.
			input.Local = (pa * weight.x + pb * weight.y + pc * weight.z).xzy;
			input.AxisX = normalize(mul((float3x3)out34, float3(1, 0, 0))).xzy;
			input.AxisY = normalize(mul((float3x3)out34, float3(0, 0, 1))).xzy;
			input.AxisZ = normalize(mul((float3x3)out34, float3(0, 1, 0))).xzy;
			input.Signals = r.signals;
			input.Signals2 = r.signals2;
			input.Behind = 1000.0;
			if (r.photo == HANGS)
			{
				input.Tint2 = r.signals;
				RayQuery<RAY_FLAG_FORCE_OPAQUE> wall;
				RayDesc rest = { where, 0.0, toward, 50.0 };
				wall.TraceRayInline(world, RAY_FLAG_NONE, SOLID, rest);
				wall.Proceed();
				if (wall.CommittedStatus() == COMMITTED_TRIANGLE_HIT) input.Behind = wall.CommittedRayT() * (bounce == 0 ? dot(toward, view.ahead) : 1.0);
			}
			Dent(input);
			matter = faces[r.firstFace + face];
			if (matter == GLITTER) input.Rest = (mul(out34, float4(na, 1.0)) + view.centre).xzy;
			Shade(matter, r.photo, input, o);
			float3 bent = n;
			if (o.world) bent = normalize(o.Normal.xzy);
			else if (abs(o.Normal.x) + abs(o.Normal.y) > 1e-4)
			{
				const float2 u1 = ub - ua, u2 = uc - ua;
				const float turn = u1.x * u2.y - u1.y * u2.x;
				float3 t = (e1 * u2.y - e2 * u1.y) * sign(turn), s = (e2 * u1.x - e1 * u2.x) * sign(turn);
				t = normalize(t - n * dot(n, t) + 1e-9); s = normalize(s - n * dot(n, s) + 1e-9);
				bent = normalize(t * o.Normal.x + s * o.Normal.y + n * o.Normal.z);
			}
			under = n;
			if (dot(bent, -toward) > 0.02 || o.kind == 3) n = bent;
			if (o.kind == 1)
			{
				const float3 below = normalize(o.Under.xzy);
				if (dot(below, -toward) > 0.02) under = below;
			}
		}
		if (o.kind != 1) { under = n; o.Coat = 0.0; }
		if (o.kind >= 4 && !(o.kind == 4 && dice.next() < o.Opacity))
		{
			// Light that is added, light that is taken away, or a gap between drops: the ray goes on.
			if (o.kind == 5 && !((matter == HALO || matter == GLITTER) && bounce > 0)) total += share * o.Base;
			if (o.kind == 6) share *= o.Base;
			from = where + toward * 1e-4;
			travelled += far;
			if (++passed > 600) break;
			continue;
		}
		const float3 v = -toward, base = saturate(o.Base);
		const float3 start = where + plain * (0.0005 + 1e-4 * length(where - view.eye) * 0.2);
		if (o.kind == 4)
		{
			// Something small in the air: half of the light comes from everywhere, half depends on the side, as in the volumes of the engine.
			if (!seen) { albedo[id.xy] += float4(base, 1); facing[id.xy] += float4(n, 1); seen = true; }
			const float each = 1.0 / 3.1415927;
			total += share * base * each * max(0.25 + 0.5 * dot(n, view.sun), 0.0) * sunAt(where, view.sun);
			if (view.lampCount > 0)
			{
				const Lamp lamp = lamps[min(uint(dice.next() * view.lampCount), view.lampCount - 1)];
				const float3 way = lamp.place - where;
				const float d2 = dot(way, way), d = sqrt(d2);
				const float3 l = way / d;
				const float cone = lamp.spread > 0.0 ? smoothstep(lamp.spread, 1.0, l.y) : 1.0;
				if (d < 90.0 && cone > 0.0 && open(where, l, d - 0.35)) total += share * base * each * max(0.25 + 0.5 * dot(n, l), 0.0) * lamp.colour * (lamp.power * cone / max(d2, 0.25)) * view.lampCount;
			}
			float3 beside, gives;
			float off;
			if (lampBy(where, dice, beside, off, gives) && open(where, beside, off - 0.35)) total += share * base * each * max(0.25 + 0.5 * dot(n, beside), 0.0) * gives;
			const float z = 2.0 * dice.next() - 1.0, turn = 6.2831853 * dice.next(), ring = sqrt(max(0.0, 1.0 - z * z));
			toward = dice.next() < 0.5 ? float3(ring * cos(turn), z, ring * sin(turn)) : onCosine(n, dice.pair());
			share *= base;
			from = where + toward * 1e-4;
			travelled += far;
			wander = max(wander, 0.35);
			++bounce;
			continue;
		}
		if (o.kind == 2)
		{
			// A pane: its two faces reflect, dust on it scatters, the rest goes through.
			const float once = 0.04 + 0.96 * schlick(dot(n, v)), both = 2.0 * once / (1.0 + once), often = crossed == 0 ? clamp(both, 0.35, 0.95) : both, roll = dice.next();
			if (dot(plain, view.sun) > 0.0) total += share * (respond(v, view.sun, n, 0.0, 0.04, 0.01, 0.0) + o.Opacity * base / 3.1415927 * dot(n, view.sun)) * sunAt(start, view.sun);
			travelled += far;
			if (roll < often)
			{
				share *= both / often;
				seen = true;		// the pictures of colours and directions that help against noise show what lies behind the glass
				toward = reflect(toward, n);
				if (dot(toward, plain) <= 0.0) toward = reflect(toward, plain);
				from = start;
				++bounce;
			}
			else if (roll < often + (1.0 - often) * o.Opacity)
			{
				toward = onCosine(n, dice.pair());
				share *= base * (1.0 - both) / (1.0 - often);
				from = start;
				++bounce;
			}
			else
			{
				share *= o.Transmit * (1.0 - both) / (1.0 - often);
				from = where - plain * 0.0005;
			}
			if (++crossed > 12) break;
			continue;
		}
		if (!seen)
		{
			albedo[id.xy] += float4(saturate(o.Base + 0.04 * o.Specular), 1);
			facing[id.xy] += float4(n, 1);
			seen = true;
			if (view.truth == 0)
			{
				// The pass over the finished picture. It takes the mist on the way into account itself.
				Out pass = {};
				input.Matter = base; input.Bent = n.xzy; input.Rough = o.Roughness; input.Metal = o.Metallic; input.Gloss = o.Specular; input.Hollow = o.Occlusion;
				Shade(LAMPS, 0, input, pass);
				total += before * pass.Base;
			}
		}
		// The glass of the lamps only counts where it can be seen: what they light has been counted as light of lamps.
		if (matter != LIGHT || wander < 0.1) total += share * o.Emissive;
		const float3 f0 = lerp((0.08 * o.Specular).xxx, base, o.Metallic);
		const float rough = max(o.Roughness, wander), alpha = max(rough * rough, 0.002);

		// The sun is a disc of half a degree.
		const float3 sun = normalize(view.sun + onCosine(view.sun, dice.pair()) * view.sunSize * dice.next());
		if (o.kind == 3)
		{
			// A leaf: its bent normal says how it is lit, whichever side the sun is on; what goes through is spread as in the engine (TwoSidedBxDF).
			const float3 aside = where + plain * ((dot(plain, sun) > 0.0 ? 1.0 : -1.0) * 0.0008);
			const float wrap = saturate((0.5 - dot(n, sun)) / 2.25), beyond = saturate(-dot(v, sun)), d = (beyond * 0.36 - beyond) * beyond + 1.0;
			total += share * (respond(v, sun, n, base, 0.08 * o.Specular, max(alpha, 0.01), 0.0) + o.Through * wrap * 0.36 / (3.1415927 * d * d)) * sunAt(aside, sun);
			float3 beside, gives;
			float off;
			if (lampBy(where, dice, beside, off, gives) && open(where + plain * ((dot(plain, beside) > 0.0 ? 1.0 : -1.0) * 0.0008), beside, off - 0.35))
				total += share * gives * (respond(v, beside, n, base, 0.08 * o.Specular, max(alpha, 0.01), 0.0) + o.Through * saturate((0.5 - dot(n, beside)) / 2.25) * 0.2);
			const float3 back = min(o.Through * 0.8, 0.9), front = base * o.Occlusion;
			const float often = clamp(dot(back, float3(0.33)) / max(dot(back + front, float3(0.33)), 1e-4), 0.1, 0.9);
			const float3 seenSide = dot(n, v) > 0.0 ? n : -n;
			const bool across = dice.next() < often;
			toward = onCosine(across ? -seenSide : seenSide, dice.pair());
			share *= across ? back * o.Occlusion / often : front / (1.0 - often);
			from = where + plain * (dot(toward, plain) > 0.0 ? 0.0008 : -0.0008);
			travelled += far;
			wander = max(wander, 0.35);
			if (++bounce > 2)
			{
				const float stay = min(max(share.x, max(share.y, share.z)) + 0.05, 1.0);
				if (dice.next() > stay) break;
				share /= stay;
			}
			continue;
		}
		if (dot(n, sun) > 0.0 && dot(plain, sun) > 0.0) total += share * answer(o, v, sun, n, under, base, f0, alpha, 0.01) * sunAt(start, sun);

		// One flame out of all.
		if (view.lampCount > 0)
		{
			const uint pick = min(uint(dice.next() * view.lampCount), view.lampCount - 1);
			const Lamp lamp = lamps[pick];
			const float3 way = lamp.place - start;
			const float d2 = dot(way, way), d = sqrt(d2);
			const float3 l = way / d;
			const float cone = lamp.spread > 0.0 ? smoothstep(lamp.spread, 1.0, l.y) : 1.0;
			if (d < 90.0 && cone > 0.0 && dot(n, l) > 0.0 && open(start, l, d - 0.35)) total += share * answer(o, v, l, n, under, base, f0, alpha, 0.02) * lamp.colour * (lamp.power * cone / max(d2, 0.25)) * view.lampCount;
		}

		{
			float3 l, gives;
			float d;
			if (lampBy(start, dice, l, d, gives) && dot(n, l) > 0.0 && open(start, l, d - 0.35)) total += share * answer(o, v, l, n, under, base, f0, alpha, 0.02) * gives;
		}

		// Where the light goes next: off the lacquer, or off what lies below it.
		if (o.Coat > 0.0)
		{
			const float top = (0.04 + 0.96 * schlick(dot(n, v))) * o.Coat, often = clamp(top, 0.15, 0.95);
			if (dice.next() < often)
			{
				const float shine = max(max(o.CoatRough, wander) * max(o.CoatRough, wander), 0.0005);
				toward = reflect(-v, onFacets(v, n, shine, dice.pair()));
				if (dot(toward, plain) <= 0.0) break;
				share *= top / often;
				from = start;
				travelled += far;
				++bounce;
				continue;
			}
			share *= (1.0 - top) / (1.0 - often);
			n = under;
		}
		const float3 fresnel = f0 + (max((1.0 - rough).xxx, f0) - f0) * pow(1.0 - saturate(dot(n, v)), 5.0);
		const float3 matt = base * (1.0 - o.Metallic) * (1.0 - fresnel);
		const float shine = dot(fresnel, float3(0.33)), dull = dot(matt, float3(0.33)), odds = clamp(shine / max(shine + dull, 1e-4), 0.08, 0.95);
		if (dice.next() < odds)
		{
			const float3 h = onFacets(v, n, alpha, dice.pair());
			toward = reflect(-v, h);
			share *= (f0 + (1.0 - f0) * pow(1.0 - saturate(dot(v, h)), 5.0)) * shadowed(saturate(dot(n, toward)) + 1e-4, alpha) / odds;
		}
		else
		{
			toward = onCosine(n, dice.pair());
			share *= matt * o.Occlusion / (1.0 - odds);
			wander = max(wander, 0.35);
		}
		if (dot(toward, plain) <= 0.0 || !all(isfinite(share))) break;
		from = start;
		travelled += far;
		if (++bounce > 2)
		{
			const float stay = min(max(share.x, max(share.y, share.z)) + 0.05, 1.0);
			if (dice.next() > stay) break;
			share /= stay;
		}
	}
	total = min(total, 60000.0);
	if (all(isfinite(total))) light[id.xy] += float4(total, 1.0);
}

/** The dome with its clouds, once for all rays that have already met something: 16 looks for each pixel. */
RWTexture2D<float4> dome;

[shader("compute")]
[numthreads(8, 8, 1)]
void Dome(uint3 id : SV_DispatchThreadID)
{
	uint2 size;
	dome.GetDimensions(size.x, size.y);
	if (any(id.xy >= size)) return;
	float3 sum = 0.0;
	for (uint k = 0; k < 16; ++k)
	{
		const float2 at = (float2(id.xy) + frac(float2(0.5 + 0.754877 * k, 0.5 + 0.569840 * k))) / float2(size);
		const float across = 1.0 - 2.0 * at.y, high = max(sign(across) * across * across * 1.5707963, 0.0005), turn = 6.2831853 * at.x;
		sum += min(heaven(view.eye, float3(cos(high) * cos(turn), sin(high), cos(high) * sin(turn)), 0.006, float(k)), 60000.0);
	}
	dome[id.xy] = float4(sum / 16.0, 1.0);
}

/** The shaders that move the points of a material, run on the points of a mesh: Move() stands in front of this file. */
RWStructuredBuffer<float3, ScalarDataLayout> shifts;
struct Mover { uint count, which; float3 place, eye; float4 wind, signals[4]; };
ConstantBuffer<Mover> mover;

[shader("compute")]
[numthreads(64, 1, 1)]
void Shift(uint3 id : SV_DispatchThreadID)
{
	if (id.x >= mover.count) return;
	const Point p = points[id.x];
	In input = {};
	input.UV0 = float2(p.u0, p.v0);
	input.UV1 = float2(p.u1, p.v1);
	input.Local = unpackPoint(p).xzy;
	input.Position = (unpackPoint(p) + mover.place).xzy;
	input.Eye = mover.eye.xzy;
	input.Wind = mover.wind;
	input.Signals = mover.signals[0];
	input.Signals2 = mover.signals[1];
	input.Signals3 = mover.signals[2];
	input.Signals4 = mover.signals[3];
	shifts[id.x] = Move(mover.which, input).xzy * 0.01;
}
