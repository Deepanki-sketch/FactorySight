"""Subsystem 1: Machine Monitoring — telemetry inspection, trend analysis, and sensor health checks."""

from __future__ import annotations

from typing import List

from backend.schemas import (
    AssemblyLineId,
    EvidenceStatus,
    FactoryStateSnapshot,
    MachineMonitoringOutput,
)


class MachineMonitoringSubsystem:
    TEMP_WARNING_C = 82.0
    TEMP_CRITICAL_C = 90.0
    VIB_WARNING_MMS = 6.0
    VIB_CRITICAL_MMS = 8.0

    def inspect(
        self,
        factory_state: FactoryStateSnapshot,
        line_id: AssemblyLineId = AssemblyLineId.LINE_1,
    ) -> MachineMonitoringOutput:
        line = factory_state.lines[line_id]
        tel = line.telemetry
        anomalies: List[str] = []
        thresholds: List[str] = []
        dq_flags: List[str] = []
        data_missing = False

        if tel.stale:
            dq_flags.append("STALE_TELEMETRY: Timestamp exceeded freshness threshold.")
            data_missing = True
        if tel.temperature_c is None or tel.vibration_mms is None:
            dq_flags.append("MISSING_SENSOR_VALUES: Temperature or vibration channel null.")
            data_missing = True
        if tel.sensor_fault_note:
            dq_flags.append(tel.sensor_fault_note)

        # Impossible physical values check
        if tel.temperature_c is not None and (tel.temperature_c < -20 or tel.temperature_c > 250):
            dq_flags.append(f"IMPOSSIBLE_VALUE: temperature_c={tel.temperature_c} out of physical sensor bounds.")
            data_missing = True

        severity = "NORMAL"
        if tel.temperature_c is not None:
            if tel.temperature_c >= self.TEMP_CRITICAL_C:
                anomalies.append(f"Critical thermal excursion: {tel.temperature_c:.1f}C")
                thresholds.append(f"TEMP_CRITICAL ({self.TEMP_CRITICAL_C}C) CROSSED")
                severity = "CRITICAL"
            elif tel.temperature_c >= self.TEMP_WARNING_C:
                anomalies.append(f"Elevated operating temperature: {tel.temperature_c:.1f}C")
                thresholds.append(f"TEMP_WARNING ({self.TEMP_WARNING_C}C) CROSSED")
                severity = "WARNING"

        if tel.vibration_mms is not None:
            if tel.vibration_mms >= self.VIB_CRITICAL_MMS:
                anomalies.append(f"Critical mechanical vibration: {tel.vibration_mms:.2f} mm/s")
                thresholds.append(f"VIB_CRITICAL ({self.VIB_CRITICAL_MMS} mm/s) CROSSED")
                severity = "CRITICAL"
            elif tel.vibration_mms >= self.VIB_WARNING_MMS:
                anomalies.append(f"Rising shaft vibration: {tel.vibration_mms:.2f} mm/s")
                thresholds.append(f"VIB_WARNING ({self.VIB_WARNING_MMS} mm/s) CROSSED")
                if severity == "NORMAL":
                    severity = "WARNING"

        # Trend analysis over recent history window
        trend = "STABLE"
        hist_t = line.temperature_history
        hist_v = line.vibration_history
        if len(hist_t) >= 3:
            delta_t = hist_t[-1] - hist_t[0]
            delta_v = (hist_v[-1] - hist_v[0]) if len(hist_v) >= 3 else 0.0
            if delta_t > 3.5 or delta_v > 0.8:
                trend = f"RISING (+{delta_t:.1f}C, +{delta_v:.2f} mm/s over window)"
            elif delta_t < -2.5:
                trend = f"COOLING ({delta_t:.1f}C over window)"

        return MachineMonitoringOutput(
            line_id=line_id,
            current_readings={
                "temperature_c": tel.temperature_c,
                "vibration_mms": tel.vibration_mms,
                "pressure_bar": tel.pressure_bar,
                "speed_pct": tel.speed_pct,
                "load_share_pct": tel.load_share_pct,
                "current_amp": tel.current_amp,
                "timestamp": tel.timestamp,
            },
            anomalies_detected=anomalies,
            severity=severity if not data_missing else "DEGRADED_DATA",
            trend_direction=trend,
            thresholds_crossed_or_approached=thresholds,
            data_quality_flags=dq_flags,
            data_missing=data_missing,
            evidence_status=EvidenceStatus.MISSING_DATA if data_missing else EvidenceStatus.OBSERVATION,
        )
