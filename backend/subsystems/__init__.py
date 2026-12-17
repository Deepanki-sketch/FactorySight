"""Five mandatory industrial subsystems orchestrated by Executor."""

from backend.subsystems.inventory_management import InventoryManagementSubsystem
from backend.subsystems.machine_monitoring import MachineMonitoringSubsystem
from backend.subsystems.predictive_maintenance import PredictiveMaintenanceSubsystem
from backend.subsystems.production_planning import ProductionPlanningSubsystem
from backend.subsystems.quality_control import QualityControlSubsystem

__all__ = [
    "MachineMonitoringSubsystem",
    "PredictiveMaintenanceSubsystem",
    "QualityControlSubsystem",
    "InventoryManagementSubsystem",
    "ProductionPlanningSubsystem",
]
