"""Surface classes and their physics values: ``materials.json``, ``orchados.sim_materials/1``.

The scene exporter writes these values into the Gazebo and USD scenes; the field
tools (``orchados-pipeline field calibrate``) replace defaults with values measured
by MARABA-I (docs/simulasyon-sahneleri.md §5–§7).

``materials-v0`` is a set of guesses, not measurements: every value's provenance
says ``default`` until a field run replaces it.
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import Field

from ..hashing import hash_object
from ..models import Model, read_model, write_model

SurfaceClass = Literal["kirac_tasli", "surulmus", "otlu", "yol", "set_kenari"]
SurfaceState = Literal["dry", "wet"]
SURFACE_CLASSES: tuple[str, ...] = ("kirac_tasli", "surulmus", "otlu", "yol", "set_kenari")
SURFACE_STATES: tuple[str, ...] = ("dry", "wet")
PROPERTIES: tuple[str, ...] = (
    "mu",
    "mu2",
    "rolling_resistance",
    "roughness_rms_m",
    "sinkage_m",
)


class SurfaceValues(Model):
    mu: float = Field(gt=0)  # Coulomb friction, primary direction
    mu2: float = Field(gt=0)  # Coulomb friction, second direction
    rolling_resistance: float = Field(ge=0)  # dimensionless coefficient (force / normal load)
    roughness_rms_m: float = Field(ge=0)  # RMS height of the sub-cell surface roughness
    sinkage_m: float = Field(ge=0)  # static wheel sinkage of a light robot


class SurfaceMaterial(Model):
    dry: SurfaceValues
    wet: SurfaceValues


class Provenance(Model):
    source: Literal["default", "field"]
    n: int = 0  # segments behind a field value
    runs: list[str] = Field(default_factory=list)  # session ids of the field runs
    method: str | None = None  # e.g. "field-physics-v1"


class Materials(Model):
    schema_: Literal["orchados.sim_materials/1"] = Field("orchados.sim_materials/1", alias="schema")
    version: str  # "materials-v0", or "materials-<hash8>" after a calibration
    calibrated: bool  # true when at least one value comes from the field
    classes: dict[SurfaceClass, SurfaceMaterial]
    # "<class>.<state>.<property>" -> where the value comes from. Missing key = default.
    provenance: dict[str, Provenance] = Field(default_factory=dict)
    notes: list[str] = Field(default_factory=list)

    model_config = {"extra": "forbid", "populate_by_name": True}

    def values(self, surface: str, state: str) -> SurfaceValues:
        return getattr(self.classes[surface], state)  # type: ignore[index]

    def source_of(self, surface: str, state: str, prop: str) -> Provenance:
        return self.provenance.get(f"{surface}.{state}.{prop}", Provenance(source="default"))

    def content_version(self) -> str:
        """materials-<first 8 hex of the hash of classes + provenance>."""
        body = self.model_dump(mode="json", include={"classes", "provenance"})
        return "materials-" + hash_object(body)[:8]


def _v(mu: float, crr: float, rough: float, sink: float = 0.0) -> SurfaceValues:
    return SurfaceValues(
        mu=mu, mu2=mu, rolling_resistance=crr, roughness_rms_m=rough, sinkage_m=sink
    )


def default_materials() -> Materials:
    """materials-v0: guesses for a light wheeled robot; not calibrated."""
    return Materials(
        version="materials-v0",
        calibrated=False,
        classes={
            "kirac_tasli": SurfaceMaterial(dry=_v(0.75, 0.06, 0.025), wet=_v(0.60, 0.08, 0.025)),
            "surulmus": SurfaceMaterial(
                dry=_v(0.60, 0.15, 0.04, 0.01), wet=_v(0.40, 0.25, 0.04, 0.03)
            ),
            "otlu": SurfaceMaterial(dry=_v(0.55, 0.10, 0.015), wet=_v(0.40, 0.12, 0.015, 0.01)),
            "yol": SurfaceMaterial(dry=_v(0.85, 0.04, 0.01), wet=_v(0.65, 0.05, 0.01)),
            "set_kenari": SurfaceMaterial(dry=_v(0.60, 0.10, 0.03), wet=_v(0.45, 0.15, 0.03, 0.01)),
        },
        notes=["materials-v0: guessed values, not measured (docs/simulasyon-sahneleri.md §5)"],
    )


def load_materials(path: Path | None) -> Materials:
    """The file at path, or materials-v0 when path is None."""
    return default_materials() if path is None else read_model(Materials, Path(path))


def write_materials(materials: Materials, path: Path) -> Path:
    return write_model(materials, Path(path))
