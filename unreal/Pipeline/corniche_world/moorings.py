"""The harbours as the aerial photograph of the IGN shows them, measured by hand on a grid of metres: x east and z south of the origin of the map.

The surveys do not know them: pontoons are too narrow, and boats, tents and lorries were measured as if they were ground.
"""

WOOD, CONCRETE = "wood", "concrete"

# (what the deck is made of, its width, the points of its axis). The end on land lies a metre or two behind the edge of the quay.
PONTOONS = [
    # Port Hercule, west and north
    (WOOD, 2.5, [(2372.1, 100.0), (2366.1, 128.2), (2375.7, 188.0)]),
    (CONCRETE, 4.3, [(2376.0, 188.0), (2387.8, 246.0)]),
    (CONCRETE, 4.4, [(2391.6, 262.0), (2402.2, 326.0)]),
    (WOOD, 2.5, [(2402.2, 326.0), (2415.4, 385.1)]),
    (CONCRETE, 3.4, [(2409.7, 102.4), (2413.4, 120.9), (2422.4, 176.0)]),
    (CONCRETE, 3.6, [(2450.8, 317.5), (2461.2, 371.8)]),
    (CONCRETE, 5.4, [(2540.7, 0.0), (2559.7, 124.3)]),
    (CONCRETE, 2.4, [(2673.0, 132.8), (2731.3, 122.5)]),
    (CONCRETE, 1.2, [(2698.6, 129.0), (2700.8, 142.0)]),
    (CONCRETE, 1.2, [(2709.1, 127.2), (2711.7, 140.0)]),
    (CONCRETE, 13.6, [(2822.8, -30.0), (2829.5, -7.6)]),
    (CONCRETE, 2.4, [(2823.0, -9.0), (2826.6, 3.3)]),
    (CONCRETE, 2.4, [(2834.3, -13.0), (2837.6, 0.0)]),
    (WOOD, 2.5, [(2861.2, -48.0), (2869.1, -12.4), (2879.0, -16.4)]),
    (WOOD, 13.5, [(2888.6, -59.0), (2899.3, -31.0)]),
    # Port Hercule, south
    (WOOD, 4.5, [(2452.5, 396.4), (2455.4, 407.3)]),
    (CONCRETE, 4.5, [(2455.6, 408.0), (2472.6, 468.0)]),
    (CONCRETE, 2.7, [(2483.0, 384.5), (2502.6, 458.5)]),
    (CONCRETE, 8.0, [(2517.2, 374.0), (2536.6, 451.0)]),
    (CONCRETE, 11.0, [(2495.7, 374.5), (2535.7, 365.1)]),
    (CONCRETE, 3.6, [(2563.5, 296.4), (2597.0, 433.0)]),
    (CONCRETE, 4.0, [(2619.3, 317.5), (2645.6, 418.0)]),
    (CONCRETE, 2.6, [(2679.0, 344.5), (2691.8, 406.0)]),
    (CONCRETE, 4.0, [(2748.4, 350.0), (2757.6, 386.0)]),
    (CONCRETE, 3.6, [(2742.5, 350.0), (2754.0, 348.5)]),
    (CONCRETE, 3.0, [(2762.4, 352.7), (2769.4, 381.5)]),
    # Fontvieille
    (WOOD, 2.2, [(1979.0, 755.9), (2049.6, 707.6)]),
    (CONCRETE, 3.3, [(2050.6, 672.2), (2073.6, 697.3)]),
    (CONCRETE, 2.5, [(2099.3, 769.6), (2171.8, 814.2)]),
    (CONCRETE, 2.5, [(2228.2, 832.4), (2233.9, 921.5)]),
    (CONCRETE, 5.8, [(2286.4, 840.0), (2292.6, 906.0)]),
    (CONCRETE, 2.4, [(2257.3, 777.8), (2304.0, 785.5)]),
    # Cap d'Ail
    (CONCRETE, 2.9, [(1847.7, 1252.3), (1778.2, 1320.9)]),
    (CONCRETE, 2.9, [(1874.0, 1272.3), (1803.6, 1340.9)]),
    (CONCRETE, 2.9, [(1905.8, 1295.1), (1837.3, 1365.5)]),
    (CONCRETE, 3.3, [(1944.0, 1324.2), (1878.2, 1393.6)]),
]

# Water where the survey has measured moored boats: the harbour of Silva Maris below Eze, and a corner of Port Hercule.
WATER = [
    [(-3394.0, 2213.6), (-3357.0, 2225.6), (-3352.0, 2232.0), (-3331.0, 2238.0), (-3338.3, 2262.0), (-3361.4, 2295.4), (-3368.0, 2298.2), (-3384.5, 2291.9), (-3399.4, 2279.4), (-3408.8, 2266.0), (-3412.4, 2257.5)],
    [(2713.0, 367.0), (2728.5, 367.0), (2728.5, 391.2), (2713.0, 395.4)],
]

# Quays outside Monaco, whose edges the web version does not have.
QUAYS = [
    [(-3357.0, 2225.6), (-3394.0, 2213.6), (-3412.4, 2257.5), (-3408.8, 2266.0), (-3399.4, 2279.4), (-3384.5, 2291.9), (-3368.0, 2298.2), (-3361.4, 2295.4), (-3338.3, 2262.0), (-3330.4, 2236.0)],
]

# Where boats are looked for: x0, z0, x1, z1.
HARBOURS = {"hercule": (2323, -60, 3123, 540), "fontvieille": (1960, 660, 2360, 940), "ail": (1690, 1200, 1960, 1520), "eze": (-3425, 2205, -3315, 2305)}

# Open sea inside those squares: foam on the breakwaters is no boat.
OPEN = [
    [(3038.0, 190.0), (2931.0, 340.0), (2832.0, 445.0), (2832.0, 545.0), (3130.0, 545.0), (3130.0, 90.0)],
    [(2304.0, 655.0), (2365.0, 655.0), (2365.0, 945.0), (2304.0, 945.0)],
    [(1712.0, 1392.0), (1846.0, 1474.0), (1872.0, 1440.0), (1965.0, 1436.0), (1965.0, 1525.0), (1685.0, 1525.0), (1685.0, 1392.0)],
]

# Boats at anchor in the bay: drawing, x, z, length, width, and which way the bow points. Those that were under way on the photograph are left out.
ANCHORED = [
    ("yacht", 1347.7, 2427.3, 31.4, 7.0, (112, -57)), ("superyacht", 4287.5, -816.0, 44.0, 8.2, (107, 140)), ("yacht", -2494.3, 2048.5, 24.0, 6.2, (88, 39)), ("sloop", -487.8, 1690.0, 16.5, 4.4, (12, 65)),
    ("cruiser", -408.8, 1643.0, 12.6, 4.0, (48, -16)), ("cruiser", -472.3, 1607.6, 11.3, 3.6, (26, -37)), ("sloop", -360.4, 1756.0, 10.2, 3.5, (-15, -38)), ("cruiser", -450.0, 1679.5, 11.5, 3.4, (38, -26)),
    ("launch", 3896.2, -659.6, 8.7, 2.9, (-22, -27)), ("cruiser", -355.8, 1717.0, 9.0, 3.1, (2, -36)), ("launch", -336.9, 1738.6, 8.7, 2.9, (-29, -19)), ("launch", -2800.8, 1829.1, 7.8, 2.8, (26, 17)),
    ("flybridge", -447.1, 1747.4, 14.0, 4.2, (51, 23)), ("launch", -444.5, 1592.2, 7.4, 2.7, (20, -22)), ("rib", -2641.4, 1846.5, 7.2, 2.6, (21, 20)), ("sloop", 3816.0, -519.5, 31.0, 6.6, (120, 88)),
    ("launch", -509.0, 1648.5, 7.0, 2.4, (3, -28)), ("launch", 3326.8, -634.8, 8.5, 2.6, (26, -22)),
]
BUOYS = [(2846.7, 53.1), (2860.0, 106.0), (-2712.0, 2285.0), (-2538.0, 2186.0), (-2905.0, 2266.0)]


def deck(width, axis, more=0.0):
    """Outlines of the straight pieces of a pontoon, `more` metres wider on each side, as lists of points."""
    out = []
    for (x0, z0), (x1, z1) in zip(axis, axis[1:]):
        size = ((x1 - x0) ** 2 + (z1 - z0) ** 2) ** 0.5
        ux, uz, half = (x1 - x0) / size, (z1 - z0) / size, 0.5 * width + more
        out.append([(x0 - half * uz, z0 + half * ux), (x1 - half * uz, z1 + half * ux), (x1 + half * uz, z1 - half * ux), (x0 + half * uz, z0 - half * ux)])
    return out
