#include "Corniche/VehicleSpec.h"

namespace corniche
{
VehicleSpec makeRS6()
{
	VehicleSpec v;
	v.name = "RS6";
	v.mass = 2150.0;                 // published: EU kerb weight, driver included
	v.wheelbase = 2.930;             // published, rounded
	v.frontWeight = 0.55;
	v.cgHeight = 0.555;
	v.inertia = {830.0, 3750.0, 4120.0};
	v.steeringRatio = 13.2;
	v.speedLimit = 305.0 / 3.6;      // published, with ceramic brakes and the matching package
	v.rearSteerLow = 5.0 * kDeg;     // published for the optional all-wheel steering
	v.rearSteerHigh = 2.0 * kDeg;    // published
	v.damperScale = {0.72, 1.0, 1.28};
	// Outer size published. The bumpers are narrower than the flanks, like rounded corners.
	v.hull = {{{{-2.25, -0.97, 0.15}, {2.15, 0.97, 0.92}}, {{-2.49, -0.80, 0.22}, {2.49, 0.80, 0.88}}, {{-2.25, -0.66, 0.92}, {0.75, 0.66, 1.43}}}};
	v.water.solids = 0.70;
	v.water.hold = {{-2.15, -0.90, 0.28}, {0.95, 0.90, 1.43}};
	v.water.air = 3.65;              // 2.8 m³ for the passengers and 0.85 m³ of boot up to the roof
	v.water.intake = {2.05, 0.0, 0.66}; // above the radiators, behind the edge of the bonnet

	AxleSpec front;
	front.x = v.wheelbase * (1.0 - v.frontWeight);
	front.track = 1.668;             // published
	front.unsprungMass = 58.0;
	front.springRate = 45000.0;
	front.antiRollRate = 33000.0;
	front.bumpDamping = 2300.0;
	front.reboundDamping = 4300.0;
	front.bumpTravel = 0.080;
	front.droopTravel = 0.090;
	front.rollCentre = 0.065;
	front.antiBrake = 0.075;
	front.antiDrive = 0.030;
	front.camber = -1.1 * kDeg;
	front.camberGain = -20.0 * kDeg;
	front.toe = 0.06 * kDeg;
	front.rollSteerCompliance = -0.00045;
	front.brakeTorque = 5600.0;
	front.discMass = 9.6;
	front.discArea = 0.36;
	front.carbonCeramic = true;      // 440 mm, published option
	front.maxSteer = 37.0 * kDeg;
	front.mechanicalTrail = 0.026;
	TyreSpec& tyre = front.tyre;     // 285/30 R22
	tyre.radius = 0.3649;            // from the size
	tyre.width = 0.285;
	tyre.sidewall = 0.0855;
	tyre.inertia = 2.35;
	tyre.verticalStiffness = 3.35e5;
	tyre.verticalDamping = 620.0;
	tyre.pressureKpa = 270.0;
	tyre.nominalLoad = 5300.0;
	tyre.gripX = 1.170;
	tyre.gripY = 1.100;
	tyre.loadLossX = 0.070;
	tyre.loadLossY = 0.095;
	tyre.slipStiffness = 27.0;
	tyre.corneringStiffness = 19.5;
	tyre.rollingResistance = 0.0105;

	AxleSpec rear = front;
	rear.x = -v.wheelbase * v.frontWeight;
	rear.track = 1.651;              // published
	rear.unsprungMass = 55.0;
	rear.springRate = 45500.0;
	rear.antiRollRate = 24000.0;
	rear.bumpDamping = 2200.0;
	rear.reboundDamping = 4100.0;
	rear.rollCentre = 0.110;
	rear.antiBrake = 0.140;
	rear.antiDrive = 0.110;
	rear.camber = -1.4 * kDeg;
	rear.toe = 0.10 * kDeg;
	rear.rollSteerCompliance = 0.00020;
	rear.brakeTorque = 3200.0;
	rear.discMass = 6.0;
	rear.discArea = 0.27;
	rear.maxSteer = 0.0;
	rear.mechanicalTrail = 0.0;
	rear.tyre.inertia = 2.10;
	v.axles = {front, rear};

	EngineSpec& e = v.engine;
	e.cylinders = 8;
	e.displacementLitres = 3.996;    // published
	// 800 Nm from 2,050 to 4,500 rpm and 441 kW from 6,000 to 6,250 rpm are published, the ends of the curve are estimates.
	e.fullTorque = {{500, 300}, {1000, 470}, {1500, 660}, {2050, 800}, {4500, 800}, {5200, 760}, {6000, 702}, {6250, 674}, {6800, 590}};
	e.idleRpm = 650.0;
	e.limiterRpm = 6800.0;
	e.inertia = 0.30;
	e.frictionA = 26.0;
	e.frictionB = 7.0;
	e.frictionC = 0.9;
	e.turbo = true;
	e.atmosphericShare = 0.48;
	e.spoolAt1500 = 0.75;
	e.spoolAt5000 = 0.20;
	e.intakeLag = 0.050;
	e.crankAxis = -1.0;

	GearboxSpec& g = v.gearbox;      // ZF 8HP
	g.gears = 8;
	g.ratios = {4.714, 3.143, 2.106, 1.667, 1.285, 1.000, 0.839, 0.667}; // published
	g.reverse = 3.317;               // published
	g.finalDrive = 3.204;            // published
	g.device = LaunchDevice::TorqueConverter;
	g.clutchCapacity = 1250.0;
	g.inputInertia = 0.10;
	g.outputInertia = 0.06;
	g.efficiency = 0.890;
	g.powerShift = true;
	g.shiftTime = {0.34, 0.24, 0.17};
	g.shaftStiffness = 2100.0;
	g.shaftDamping = 26.0;
	g.converterStallTorqueRatio = 1.85;
	g.converterCapacity = 0.0088;    // stall near 2,900 rpm at full torque

	DrivelineSpec& d = v.driveline;  // published: 40:60, up to 70 % front or 85 % rear
	d.frontShare = 0.40;
	d.centreFrontMax = 0.70;
	d.centreRearMax = 0.85;
	d.centrePreload = 70.0;
	d.rearLockPreload = 30.0;
	d.frontLockPreload = 30.0;
	d.vectoringTorque = 1400.0;      // sport differential

	AeroSpec& a = v.aero;
	a.dragArea = a.dragAreaOpen = 0.35 * 2.36; // Cd published, area estimated
	a.downforceFront = a.downforceFrontOpen = -0.02;
	a.downforceRear = a.downforceRearOpen = 0.03;
	a.sideArea = 2.3;
	a.yawMomentArm = 0.10;

	v.assists.absSlip = 0.105;
	v.assists.tcsSlip = {0.045, 0.080, 0.120};
	v.assists.escSideSlip = {3.5 * kDeg, 6.0 * kDeg, 10.0 * kDeg};
	v.assists.launchRpm = 2900.0;
	v.assists.launchSlip = 0.085;
	return v;
}

VehicleSpec makeSVJ()
{
	VehicleSpec v;
	v.name = "SVJ";
	v.mass = 1835.0;                 // 1,525 kg dry is published; Car and Driver weighed the SV, dry weight the same, at 3,868 lb ready to drive; plus a driver
	v.wheelbase = 2.700;             // published
	v.frontWeight = 0.43;            // published
	v.cgHeight = 0.445;
	v.inertia = {560.0, 2180.0, 2500.0};
	v.steeringRatio = 13.0;
	v.rearSteerLow = 3.0 * kDeg;
	v.rearSteerHigh = 1.5 * kDeg;
	v.damperScale = {0.78, 1.0, 1.32};
	v.hull = {{{{-2.22, -1.04, 0.11}, {2.05, 1.04, 0.74}}, {{-2.46, -0.84, 0.14}, {2.46, 0.84, 0.60}}, {{-1.50, -0.62, 0.74}, {0.85, 0.62, 1.11}}}};
	v.water.solids = 0.72;           // carbon fibre and aluminium take more room than steel, and there are 90 litres of fuel
	v.water.hold = {{-0.55, -0.80, 0.22}, {1.05, 0.80, 1.11}};
	v.water.air = 1.40;
	v.water.gaps = 0.011;
	v.water.intake = {-0.75, 0.0, 0.72}; // behind the doors, on both sides

	AxleSpec front;
	front.x = v.wheelbase * (1.0 - v.frontWeight);
	front.track = 1.720;             // published
	front.unsprungMass = 42.0;
	front.springRate = 62000.0;
	front.antiRollRate = 46000.0;
	front.bumpDamping = 2300.0;
	front.reboundDamping = 4500.0;
	front.bumpTravel = 0.062;
	front.droopTravel = 0.062;
	front.rollCentre = 0.040;
	front.antiBrake = 0.055;
	front.antiDrive = 0.020;
	front.camber = -1.6 * kDeg;
	front.camberGain = -24.0 * kDeg;
	front.toe = 0.04 * kDeg;
	front.rollSteerCompliance = -0.00025;
	front.brakeTorque = 4700.0;
	front.discMass = 6.8;            // 400 x 38 mm carbon ceramic, size published
	front.discArea = 0.31;
	front.carbonCeramic = true;
	front.maxSteer = 34.0 * kDeg;
	front.mechanicalTrail = 0.024;
	TyreSpec& tyre = front.tyre;     // 255/30 R20
	tyre.radius = 0.3305;            // from the size
	tyre.width = 0.255;
	tyre.sidewall = 0.0765;
	tyre.inertia = 1.38;
	tyre.verticalStiffness = 3.05e5;
	tyre.verticalDamping = 520.0;
	tyre.pressureKpa = 230.0;
	tyre.nominalLoad = 4100.0;
	tyre.gripX = 1.43;
	tyre.gripY = 1.23;
	tyre.loadLossX = 0.075;
	tyre.loadLossY = 0.095;
	tyre.slipStiffness = 32.0;
	tyre.corneringStiffness = 25.0;
	tyre.shapeX = 1.62;
	tyre.shapeY = 1.38;
	tyre.rollingResistance = 0.0115;
	tyre.bestTemperature = 90.0;
	tyre.coldGrip = 0.76;
	tyre.wetFactor = 0.95;

	AxleSpec rear = front;
	rear.x = -v.wheelbase * v.frontWeight;
	rear.track = 1.680;              // published
	rear.unsprungMass = 52.0;
	rear.springRate = 94000.0;
	rear.antiRollRate = 34000.0;
	rear.bumpDamping = 3200.0;
	rear.reboundDamping = 6200.0;
	rear.bumpTravel = 0.066;
	rear.droopTravel = 0.066;
	rear.rollCentre = 0.070;
	rear.antiBrake = 0.090;
	rear.antiDrive = 0.085;
	rear.camber = -1.7 * kDeg;
	rear.toe = 0.12 * kDeg;
	rear.rollSteerCompliance = 0.00012;
	rear.brakeTorque = 4100.0;
	rear.discMass = 6.2;             // 380 x 38 mm, size published
	rear.discArea = 0.28;
	rear.maxSteer = 0.0;
	rear.mechanicalTrail = 0.0;
	rear.tyre.radius = 0.35545;      // 355/25 R21
	rear.tyre.width = 0.355;
	rear.tyre.sidewall = 0.08875;
	rear.tyre.inertia = 2.25;
	rear.tyre.verticalStiffness = 3.6e5;
	rear.tyre.nominalLoad = 5600.0;
	rear.tyre.slipStiffness = 33.0;
	rear.tyre.corneringStiffness = 28.0;
	v.axles = {front, rear};

	EngineSpec& e = v.engine;
	e.cylinders = 12;
	e.displacementLitres = 6.498;    // published
	// 720 Nm at 6,750 rpm and 770 PS at 8,500 rpm are published, the rest of the curve is an estimate.
	e.fullTorque = {{600, 330}, {1000, 430}, {2000, 535}, {3000, 590}, {4000, 628}, {5000, 664}, {6000, 706}, {6750, 720}, {7500, 700}, {8000, 670}, {8500, 636}, {8800, 600}};
	e.idleRpm = 900.0;
	e.limiterRpm = 8700.0;
	e.inertia = 0.24;
	e.frictionA = 28.0;
	e.frictionB = 8.0;
	e.frictionC = 1.05;
	e.intakeLag = 0.030;
	e.crankAxis = -1.0;

	GearboxSpec& g = v.gearbox;      // Graziano ISR
	g.gears = 7;
	g.ratios = {3.909, 2.438, 1.810, 1.458, 1.185, 0.967, 0.844, 0.0}; // published
	g.reverse = 2.929;               // published
	g.finalDrive = 3.81;             // overall value that gives the published speed in each gear at 8,500 rpm
	g.device = LaunchDevice::DryClutch;
	g.clutchCapacity = 1150.0;
	g.inputInertia = 0.045;
	g.outputInertia = 0.05;
	g.efficiency = 0.880;
	g.powerShift = false;
	g.shiftTime = {0.26, 0.13, 0.05}; // 50 ms published for Corsa
	g.shaftStiffness = 1500.0;
	g.shaftDamping = 22.0;

	DrivelineSpec& d = v.driveline;
	d.frontShare = 0.0;
	d.couplingTorque = 3200.0;       // multi-plate coupling to the front axle
	d.couplingRatio = 0.35545 / 0.3305 * 0.985;
	d.rearLockPreload = 120.0;
	d.rearLockDrive = 0.42;
	d.rearLockCoast = 0.25;
	d.frontLockPreload = 40.0;
	d.frontLockDrive = 0.10;

	AeroSpec& a = v.aero;            // drag and downforce are estimates: only the top speed is published
	a.active = true;
	a.dragArea = 0.92;
	a.dragAreaOpen = 0.745;
	a.downforceFront = 0.24;
	a.downforceRear = 0.34;
	a.downforceFrontOpen = 0.09;
	a.downforceRearOpen = 0.13;
	a.vectoring = 0.20;
	a.sideArea = 1.7;
	a.yawMomentArm = 0.05;

	v.assists.absSlip = 0.100;
	v.assists.tcsSlip = {0.045, 0.085, 0.130};
	v.assists.escSideSlip = {3.5 * kDeg, 6.5 * kDeg, 11.0 * kDeg};
	v.assists.launchRpm = 4200.0;
	v.assists.launchSlip = 0.10;
	return v;
}
} // namespace corniche
