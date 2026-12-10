
import { useEffect, useMemo, useState } from "react";
import type { Avance, MaterialRequest, Report, Role, Tab } from "@/types";
import { formatDateTime } from "@/utils/format";
import { takePhoto } from "@/utils/image";
import {
  collection,
  addDoc,
  doc,
  updateDoc,
  serverTimestamp,
  Timestamp,
  getDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { AvancesList } from "@/features/reportes/components/AvancesList";
import { NavHeader } from "@/components/layout/NavHeader";
import { TabBar } from "@/components/layout/TabBar";
import {
  CAT_ICON,
  PRIORITY_BADGE,
  PRIORITY_LABELS,
  STATUS_BADGE,
} from "@/constants";

export function DetalleScreen({
  report,
  onBack,
  onTab,
  tab,
  demoMode,
  onDemoUpdate,
  onMaterialRequest,
  onRequestStatus,
  requesterName,
  requesterUid,
  viewerRole,
  materialRequests,
  isHistory = false,
}: {
  report: Report;
  onBack: () => void;
  onTab: (tab: Tab) => void;
  tab: Tab;
  viewerRole: Role;
  materialRequests: MaterialRequest[];
  isHistory?: boolean;
  demoMode?: boolean;
  onDemoUpdate?: (id: string, data: Partial<Report>) => void;
  onMaterialRequest?: (request: MaterialRequest) => void;
  onRequestStatus?: (
    id: string,
    status: "Aprobada" | "Rechazada" | "Cancelada"
  ) => void;
  requesterName?: string;
  requesterUid?: string;
}) {
  const [saving, setSaving] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  const [modal, setModal] = useState<
    "avance" | "material" | "apoyo" | "ver-avances" | "ver-material" | null
  >(null);

  const [progressStatus, setProgressStatus] = useState<
    "En proceso" | "Pendiente"
  >("En proceso");

  const [pendingReason, setPendingReason] = useState("Alumnos en clase");
  const [progressNotes, setProgressNotes] = useState("");
  const [evidenceName, setEvidenceName] = useState("");
  const [evidenceFoto, setEvidenceFoto] = useState("");
  const [material, setMaterial] = useState("");
  const [materialObservation, setMaterialObservation] = useState("");
  const [estimatedCost, setEstimatedCost] = useState("");
  const [apoyo, setApoyo] = useState("");
  const [apoyoObs, setApoyoObs] = useState("");
  const [fotoResuelto, setFotoResuelto] = useState("");

  const [horariosDisponibles, setHorariosDisponibles] = useState<
    { dia: string; inicio: string; fin: string; actividad: string }[]
  >([]);

  const [semanaActual, setSemanaActual] = useState<"A" | "B" | null>(null);

  // CARGAR HORARIOS DE FIREBASE
  useEffect(() => {
    console.log("PRUEBA HORARIOS:", {
      salon: report.salon,
      viewerRole,
      isHistory,
      demoMode,
    });

    if (viewerRole !== "tecnico" || isHistory || demoMode) {
      setHorariosDisponibles([]);
      setSemanaActual(null);
      return;
    }

    let activo = true;

    async function cargarHorarios() {
      try {
        const nombreSalon = report.salon.trim().replace(/\s+/g, "_");

        const [configSnap, horarioSnap] = await Promise.all([
          getDoc(doc(db!, "configuracion", "horarios")),
          getDoc(doc(db!, "classSchedules", nombreSalon)),
        ]);

        console.log("RESULTADO FIREBASE HORARIOS:", {
          configuracionExiste: configSnap.exists(),
          horarioExiste: horarioSnap.exists(),
          semanaActual: configSnap.data()?.semanaActual,
          datosHorario: horarioSnap.data(),
        });

        if (!activo || !configSnap.exists() || !horarioSnap.exists()) {
          if (activo) {
            setHorariosDisponibles([]);
            setSemanaActual(null);
          }
          return;
        }

        const semana = configSnap.data().semanaActual;

        if (semana !== "A" && semana !== "B") {
          setHorariosDisponibles([]);
          setSemanaActual(null);
          return;
        }

        const datos = horarioSnap.data();
        const horariosSemana = datos[`semana${semana}`];

        console.log("HORARIOS DE LA SEMANA:", horariosSemana);
        console.log("DÍAS DETECTADOS:", Object.keys(horariosSemana ?? {}));

        const dias = [
          "lunes",
          "martes",
          "miércoles",
          "jueves",
          "viernes",
        ];

        const horarios: {
          dia: string;
          inicio: string;
          fin: string;
          actividad: string;
        }[] = [];

        const aMinutos = (hora: string) => {
          const [h, m] = hora.split(":").map(Number);
          return h * 60 + m;
        };

        for (const dia of dias) {
          const bloques = horariosSemana?.[dia] ?? [];

          for (const bloque of bloques) {
            console.log(
              "BLOQUES RECIBIDOS:",
              dia,
              JSON.stringify(bloques, null, 2)
            );

            const inicio = aMinutos(bloque.inicio);
            const finOriginal = aMinutos(bloque.fin);

            // El horario del técnico termina a las 14:00.
            if (inicio >= 14 * 60) continue;

            const fin = Math.min(finOriginal, 14 * 60);

            if (fin <= inicio) continue;

            const formatoHora = (minutos: number) => {
              const horas = Math.floor(minutos / 60);
              const minutosRestantes = minutos % 60;

              return `${String(horas).padStart(2, "0")}:${String(
                minutosRestantes
              ).padStart(2, "0")}`;
            };

            horarios.push({
              dia,
              inicio: formatoHora(inicio),
              fin: formatoHora(fin),
              actividad: bloque.actividad,
            });
          }
        }

        if (activo) {
          setSemanaActual(semana);
          setHorariosDisponibles(horarios);
        }
      } catch (error) {
        console.error("Error al cargar horarios:", error);

        if (activo) {
          setHorariosDisponibles([]);
          setSemanaActual(null);
        }
      }
    }

    void cargarHorarios();

    return () => {
      activo = false;
    };
  }, [report.salon, viewerRole, isHistory, demoMode]);

  // GUARDAR CAMBIOS DEL REPORTE
  async function persistReport(data: Partial<Report>) {
    if (demoMode) {
      onDemoUpdate?.(report.id, data);
    } else {
      await updateDoc(doc(db!, "reports", report.id), data);
    }
  }

  // REGISTRAR AVANCE
  async function handleProgressSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    try {
      const nuevoAvance: Avance = {
        fecha: Timestamp.now(),
        estado: progressStatus,
        notas: progressNotes,
        por: requesterName || "Técnico",
        ...(progressStatus === "Pendiente" ? { motivo: pendingReason } : {}),
        ...(evidenceName ? { evidenciaNombre: evidenceName } : {}),
        ...(evidenceFoto ? { foto: evidenceFoto } : {}),
      };

      await persistReport({
        status: progressStatus,
        motivoPendiente:
          progressStatus === "Pendiente" ? pendingReason : "",
        notasAvance: progressNotes,
        evidenciaNombre: evidenceName,
        avances: [...(report.avances ?? []), nuevoAvance],
      });

      setProgressNotes("");
      setEvidenceName("");
      setEvidenceFoto("");
      setModal(null);
      setActionMessage("Avance registrado");
    } catch (err) {
      console.error(err);
      setActionMessage("No se pudo completar la acción");
    } finally {
      setSaving(false);
    }
  }

  // SOLICITAR MATERIAL
  async function handleMaterialSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    try {
      if (demoMode) {
        onMaterialRequest?.({
          id: `material-${Date.now()}`,
          reportId: report.id,
          tipo: "material",
          material,
          observation: materialObservation,
          estimatedCost: Number(estimatedCost) || 0,
          requestedBy: requesterName || "Técnico de mantenimiento",
          requestedByUid: requesterUid || "",
          status: "Pendiente de aprobación",
          createdAt: null,
        });

        setActionMessage("Solicitud de material enviada");
      } else {
        const request = await addDoc(collection(db!, "materialRequests"), {
          reportId: report.id,
          tipo: "material",
          material,
          observation: materialObservation,
          estimatedCost: Number(estimatedCost) || 0,
          requestedBy: requesterName || "Técnico de mantenimiento",
          requestedByUid: requesterUid || "",
          status: "Pendiente de aprobación",
          createdAt: serverTimestamp(),
        });

        await addDoc(collection(db!, "notifications"), {
          type: "solicitud_material",
          requestId: request.id,
          reportId: report.id,
          title: "Nueva solicitud de material",
          message: material,
          status: "No leída",
          createdAt: serverTimestamp(),
        });

        setActionMessage("Solicitud enviada a Administración");
      }

      setMaterial("");
      setMaterialObservation("");
      setEstimatedCost("");
      setModal(null);
    } catch (err) {
      console.error(err);
      setActionMessage("No se pudo enviar la solicitud");
    } finally {
      setSaving(false);
    }
  }

  // SOLICITAR APOYO EXTERNO
  async function handleApoyoSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    try {
      if (demoMode) {
        onMaterialRequest?.({
          id: `apoyo-${Date.now()}`,
          reportId: report.id,
          tipo: "apoyo_externo",
          material: apoyo,
          observation: apoyoObs,
          estimatedCost: 0,
          requestedBy: requesterName || "Técnico de mantenimiento",
          requestedByUid: requesterUid || "",
          status: "Pendiente de aprobación",
          createdAt: Timestamp.now(),
        });
      } else {
        const request = await addDoc(collection(db!, "materialRequests"), {
          reportId: report.id,
          tipo: "apoyo_externo",
          material: apoyo,
          observation: apoyoObs,
          estimatedCost: 0,
          requestedBy: requesterName || "Técnico de mantenimiento",
          requestedByUid: requesterUid || "",
          status: "Pendiente de aprobación",
          createdAt: serverTimestamp(),
        });

        await addDoc(collection(db!, "notifications"), {
          type: "solicitud_apoyo_externo",
          requestId: request.id,
          reportId: report.id,
          title: "Nueva solicitud de apoyo externo",
          message: apoyo,
          status: "No leída",
          createdAt: serverTimestamp(),
        });
      }

      setActionMessage("Solicitud de apoyo externo enviada a Administración");
      setApoyo("");
      setApoyoObs("");
      setModal(null);
    } catch (err) {
      console.error(err);
      setActionMessage("No se pudo enviar la solicitud");
    } finally {
      setSaving(false);
    }
  }

  // TOMAR FOTO DE REPARACIÓN
  async function handleFotoResuelto() {
    try {
      const foto = await takePhoto("camera");
      if (foto) setFotoResuelto(foto);
    } catch (err) {
      console.error(err);
      setActionMessage("No se pudo abrir la cámara");
    }
  }

  // MARCAR COMO RESUELTO
  async function handleResolve() {
    setSaving(true);

    try {
      await persistReport({
        status: "Resuelto",
        ...(fotoResuelto ? { fotoResuelto } : {}),
      });

      setActionMessage("Reporte marcado como resuelto");
      setTimeout(onBack, 1400);
    } catch (err) {
      console.error(err);
      setActionMessage("No se pudo completar la acción");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <NavHeader />

      <div className="flex-none bg-white px-5 py-2.5 border-b border-gray-100">
      </div>

      <div className="flex-1 overflow-y-auto bg-white px-5 py-4 space-y-4 scrollbar-hide">

        {/* ENCABEZADO */}
        <div className="relative flex items-center justify-between">
          <h2 className="text-[#0e1f4d] text-base font-extrabold">
            Detalles del reporte
          </h2>

          {viewerRole !== "docente" && (
            <div className="relative">
              <button
                onClick={() => setMenuOpen((open) => !open)}
                aria-label="Más opciones"
                className="w-9 h-9 rounded-xl border border-slate-200 bg-white text-[#0e1f4d] text-lg font-extrabold leading-none hover:bg-slate-50 transition"
              >
                ...
              </button>

              {menuOpen && (
                <div className="absolute right-0 top-11 z-10 w-48 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-[0_12px_30px_rgba(15,23,42,0.16)]">

                  {viewerRole === "admin" ? (
                    <>
                      <button
                        onClick={() => {
                          setMenuOpen(false);
                          setModal("ver-avances");
                        }}
                        className="w-full rounded-xl px-3 py-2.5 text-left text-xs font-extrabold text-blue-700 hover:bg-blue-50 transition"
                      >
                        {isHistory ? "Ver notas" : "Ver avances"}
                      </button>

                      <button
                        onClick={() => {
                          setMenuOpen(false);
                          setModal("ver-material");
                        }}
                        className="w-full rounded-xl px-3 py-2.5 text-left text-xs font-extrabold text-amber-700 hover:bg-amber-50 transition"
                      >
                        Ver material solicitado
                      </button>
                    </>
                  ) : viewerRole === "tecnico" && isHistory ? (
                    <>
                      <button
                        onClick={() => {
                          setMenuOpen(false);
                          setModal("ver-avances");
                        }}
                        className="w-full rounded-xl px-3 py-2.5 text-left text-xs font-extrabold text-blue-700 hover:bg-blue-50 transition"
                      >
                        Ver notas
                      </button>

                      <button
                        onClick={() => {
                          setMenuOpen(false);
                          setModal("ver-material");
                        }}
                        className="w-full rounded-xl px-3 py-2.5 text-left text-xs font-extrabold text-amber-700 hover:bg-amber-50 transition"
                      >
                        Ver material solicitado
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => {
                          setMenuOpen(false);
                          setModal("avance");
                        }}
                        disabled={saving}
                        className="w-full rounded-xl px-3 py-2.5 text-left text-xs font-extrabold text-blue-700 hover:bg-blue-50 transition disabled:opacity-60"
                      >
                        Registrar avance
                      </button>

                      <button
                        onClick={() => {
                          setMenuOpen(false);
                          setModal("material");
                        }}
                        disabled={saving}
                        className="w-full rounded-xl px-3 py-2.5 text-left text-xs font-extrabold text-amber-700 hover:bg-amber-50 transition disabled:opacity-60"
                      >
                        Solicitar material
                      </button>

                      <button
                        onClick={() => {
                          setMenuOpen(false);
                          setModal("apoyo");
                        }}
                        disabled={saving}
                        className="w-full rounded-xl px-3 py-2.5 text-left text-xs font-extrabold text-purple-700 hover:bg-purple-50 transition disabled:opacity-60"
                      >
                        Apoyo externo
                      </button>

                      <button
                        onClick={() => {
                          setMenuOpen(false);
                          setModal("ver-material");
                        }}
                        className="w-full rounded-xl px-3 py-2.5 text-left text-xs font-extrabold text-slate-600 hover:bg-slate-50 transition"
                      >
                        Historial de material
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* INFORMACIÓN DEL REPORTE */}
        <div className="bg-gray-50 rounded-2xl p-4 space-y-1.5 text-xs">
          <p>
            <span className="font-bold text-gray-400">Folio:</span>
            <span className="text-[#0e1f4d] font-extrabold ml-1">
              {(report.folio ?? report.id).replace(/[^a-z0-9]/gi, "").toUpperCase()}
            </span>
          </p>

          <p>
            <span className="font-bold text-gray-400">Fecha y hora:</span>
            <span className="text-[#0e1f4d] font-bold ml-1">
              {formatDateTime(report.createdAt)}
            </span>
          </p>

          <p>
            <span className="font-bold text-gray-400">Ubicación:</span>
            <span className="text-[#0e1f4d] font-bold ml-1">
              {report.salon}
            </span>
          </p>

          <p>
            <span className="font-bold text-gray-400">Solicitante:</span>
            <span className="text-[#0e1f4d] font-bold ml-1">
              {report.reportedBy}
            </span>
          </p>

          <p>
            <span className="font-bold text-gray-400">Categoría:</span>
            <span className="text-[#0e1f4d] font-bold ml-1">
              {CAT_ICON[report.category]} {report.category}
            </span>
          </p>

          <p>
            <span className="font-bold text-gray-400">Elemento:</span>
            <span className="text-[#0e1f4d] font-bold ml-1">
              {report.elemento}
            </span>
          </p>

          <p>
            <span className="font-bold text-gray-400">Prioridad:</span>
            <span className={`font-extrabold ml-1 ${PRIORITY_BADGE[report.priority]}`}>
              {PRIORITY_LABELS[report.priority]}
            </span>
          </p>

          <p>
            <span className="font-bold text-gray-400">Estado:</span>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ml-1 ${STATUS_BADGE[report.status]}`}>
              {report.status}
            </span>
          </p>

          {report.motivoPendiente && (
            <p>
              <span className="font-bold text-gray-400">Motivo pendiente:</span>
              <span className="text-[#0e1f4d] font-bold ml-1">
                {report.motivoPendiente}
              </span>
            </p>
          )}

          {report.description && (
            <p>
              <span className="font-bold text-gray-400">Descripción:</span>
              <span className="text-[#0e1f4d] ml-1">
                {report.description}
              </span>
            </p>
          )}
        </div>

        {/* HORARIO PARA REPARACIÓN */}
        {viewerRole === "tecnico" &&
          !isHistory &&
          horariosDisponibles.length > 0 && (
            <HorarioReparacionSection
              horariosDisponibles={horariosDisponibles}
              semanaActual={semanaActual}
            />
          )}

        {/* FOTO DEL REPORTE */}
        <div>
          <p className="text-xs font-bold text-gray-400 mb-1.5">
            Foto del reporte:
          </p>

          {report.fotos && report.fotos.length > 0 ? (
            <div className="space-y-2">
              {report.fotos.map((foto, index) => (
                <img
                  key={index}
                  src={foto}
                  alt={`Fotografía del reporte ${index + 1}`}
                  className="w-full max-h-72 rounded-2xl object-contain bg-slate-100"
                />
              ))}
            </div>
          ) : (
            <p className="text-xs text-gray-400 bg-gray-50 rounded-xl p-4 text-center">
              No se adjuntó fotografía a este reporte.
            </p>
          )}
        </div>

        {/* AVANCES DEL TÉCNICO */}
        {((report.avances?.length ?? 0) > 0 || report.notasAvance) && (
          <div>
            <p className="text-xs font-bold text-gray-400 mb-1.5">
              Avances del técnico:
            </p>
            <AvancesList report={report} />
          </div>
        )}

        {/* EVIDENCIA DE REPARACIÓN */}
        {report.fotoResuelto && (
          <div>
            <p className="text-xs font-bold text-gray-400 mb-1.5">
              Evidencia de la reparación:
            </p>
            <img
              src={report.fotoResuelto}
              alt="Evidencia de la reparación"
              className="w-full rounded-2xl object-cover"
            />
          </div>
        )}
      </div>

      {/* MODAL DE AVANCE */}
      {modal === "avance" && (
        <div className="absolute inset-0 z-20 flex items-end bg-[#0e1f4d]/30 p-3">
          <form
            onSubmit={handleProgressSubmit}
            className="w-full rounded-[26px] bg-white p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-widest text-[#17c3ce]">
                  Seguimiento
                </p>
                <h3 className="text-[#0e1f4d] text-lg font-extrabold">
                  Registrar avance
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setModal(null)}
                className="text-slate-400 text-xl px-2"
              >
                ×
              </button>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                Cambio de estado
              </label>

              <div className="grid grid-cols-2 gap-2">
                {(["En proceso", "Pendiente"] as const).map((statusOption) => (
                  <button
                    key={statusOption}
                    type="button"
                    onClick={() => setProgressStatus(statusOption)}
                    className={`rounded-xl border py-2.5 text-xs font-extrabold transition ${
                      progressStatus === statusOption
                        ? "border-[#17c3ce] bg-[#17c3ce]/10 text-[#0e1f4d]"
                        : "border-slate-200 text-slate-500"
                    }`}
                  >
                    {statusOption === "Pendiente"
                      ? "Pausado / Pendiente"
                      : statusOption}
                  </button>
                ))}
              </div>
            </div>

            {progressStatus === "Pendiente" && (
              <div>
                <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                  Motivo de pendiente
                </label>

                <select
                  value={pendingReason}
                  onChange={(e) => setPendingReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 focus:outline-none focus:border-[#17c3ce]"
                >
                  <option>Alumnos en clase</option>
                  <option>Falta de material</option>
                  <option>Falta de personal</option>
                  <option>Falta de herramienta</option>
                  <option>Esperando empresa externa</option>
                </select>
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                Notas / Avance
              </label>

              <textarea
                required
                value={progressNotes}
                onChange={(e) => setProgressNotes(e.target.value)}
                rows={3}
                placeholder="Se detectó que el filtro está tapado, se regresará a las 2:00 pm cuando salgan los niños"
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 focus:outline-none focus:border-[#17c3ce]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                Foto de evidencia (Opcional)
              </label>

              <button
                type="button"
                onClick={async () => {
                  try {
                    const foto = await takePhoto("prompt", 600, 60);

                    if (foto) {
                      setEvidenceFoto(foto);
                      setEvidenceName("Foto de evidencia");
                    }
                  } catch {
                    setActionMessage("No se pudo cargar la foto");
                  }
                }}
                className="flex w-full cursor-pointer items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs font-bold text-slate-500 hover:bg-slate-100 transition"
              >
                {evidenceFoto
                  ? "Foto lista · toca para cambiarla"
                  : "Tomar o seleccionar fotografía"}
              </button>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-full bg-[#17c3ce] py-3 text-sm font-extrabold text-white hover:bg-[#12a8b3] transition disabled:opacity-60"
            >
              {saving ? "Guardando..." : "Guardar avance"}
            </button>
          </form>
        </div>
      )}

      {/* MODAL DE MATERIAL */}
      {modal === "material" && (
        <div className="absolute inset-0 z-20 flex items-end bg-[#0e1f4d]/30 p-3">
          <form
            onSubmit={handleMaterialSubmit}
            className="w-full rounded-[26px] bg-white p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-widest text-[#17c3ce]">
                  Administración
                </p>
                <h3 className="text-[#0e1f4d] text-lg font-extrabold">
                  Solicitar material
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setModal(null)}
                className="text-slate-400 text-xl px-2"
              >
                ×
              </button>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                Material / Herramienta requerida
              </label>

              <input
                required
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
                placeholder="Gas refrigerante R410a, capacitor de 45 mf"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 focus:outline-none focus:border-[#17c3ce]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                Urgencia / Observación
              </label>

              <textarea
                required
                value={materialObservation}
                onChange={(e) => setMaterialObservation(e.target.value)}
                rows={3}
                placeholder="Se necesita para reparar minisplit de Aula 112"
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 focus:outline-none focus:border-[#17c3ce]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                Costo aproximado
              </label>

              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">
                  $
                </span>

                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  value={estimatedCost}
                  onChange={(e) => setEstimatedCost(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-7 pr-3 py-2.5 text-sm text-slate-700 focus:outline-none focus:border-[#17c3ce]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-full bg-[#0e1f4d] py-3 text-sm font-extrabold text-white hover:bg-[#172b62] transition disabled:opacity-60"
            >
              {saving ? "Enviando..." : "Enviar solicitud"}
            </button>
          </form>
        </div>
      )}

      {/* MODAL DE APOYO EXTERNO */}
      {modal === "apoyo" && (
        <div className="absolute inset-0 z-20 flex items-end bg-[#0e1f4d]/30 p-3">
          <form
            onSubmit={handleApoyoSubmit}
            className="w-full rounded-[26px] bg-white p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-widest text-[#17c3ce]">
                  Administración
                </p>
                <h3 className="text-[#0e1f4d] text-lg font-extrabold">
                  Apoyo externo
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setModal(null)}
                className="text-slate-400 text-xl px-2"
              >
                ×
              </button>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                Apoyo requerido
              </label>

              <input
                required
                value={apoyo}
                onChange={(e) => setApoyo(e.target.value)}
                placeholder="Empresa o servicio de plomería"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 focus:outline-none focus:border-[#17c3ce]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                Observación
              </label>

              <textarea
                required
                value={apoyoObs}
                onChange={(e) => setApoyoObs(e.target.value)}
                rows={3}
                placeholder="La tubería principal requiere cambio y no contamos con el equipo"
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 focus:outline-none focus:border-[#17c3ce]"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-full bg-[#0e1f4d] py-3 text-sm font-extrabold text-white hover:bg-[#172b62] transition disabled:opacity-60"
            >
              {saving ? "Enviando..." : "Enviar solicitud"}
            </button>
          </form>
        </div>
      )}

      {/* MODAL DE AVANCES */}
      {modal === "ver-avances" && (
        <div className="absolute inset-0 z-20 flex items-end bg-[#0e1f4d]/30 p-3">
          <div className="w-full max-h-[82%] overflow-y-auto rounded-[26px] bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-widest text-[#17c3ce]">
                  Seguimiento del técnico
                </p>
                <h3 className="text-[#0e1f4d] text-lg font-extrabold">
                  {isHistory ? "Notas del técnico" : "Avances registrados"}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="Cerrar"
                className="text-slate-400 text-xl px-2"
              >
                ×
              </button>
            </div>

            <p className="text-xs">
              <span className="font-bold text-slate-500">Estado actual:</span>
              <span className="font-extrabold text-[#0e1f4d]">
                {" "}{report.status}
              </span>

              {report.motivoPendiente && (
                <span className="text-slate-500">
                  {" "}· {report.motivoPendiente}
                </span>
              )}
            </p>

            <AvancesList report={report} />
          </div>
        </div>
      )}

      {/* MODAL DE MATERIAL SOLICITADO */}
      {modal === "ver-material" && (
        <div className="absolute inset-0 z-20 flex items-end bg-[#0e1f4d]/30 p-3">
          <div className="w-full max-h-[82%] overflow-y-auto rounded-[26px] bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-widest text-[#17c3ce]">
                  Solicitudes del técnico
                </p>
                <h3 className="text-[#0e1f4d] text-lg font-extrabold">
                  Material solicitado
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="Cerrar"
                className="text-slate-400 text-xl px-2"
              >
                ×
              </button>
            </div>

            <div className="space-y-2">
              {materialRequests
                .filter((request) => request.reportId === report.id)
                .map((request) => (
                  <div
                    key={request.id}
                    className="rounded-xl bg-slate-50 p-3"
                  >
                    {request.tipo === "apoyo_externo" && (
                      <span className="inline-block mb-1 text-[10px] font-extrabold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full">
                        Apoyo externo
                      </span>
                    )}

                    <p className="text-sm font-extrabold text-[#0e1f4d]">
                      {request.material}
                    </p>

                    <p className="text-xs text-slate-600 mt-1">
                      {request.observation}
                    </p>

                    {request.tipo !== "apoyo_externo" && (
                      <p className="text-xs font-bold text-emerald-700 mt-2">
                        Costo aproximado: $
                        {(request.estimatedCost ?? 0).toLocaleString(
                          "es-MX",
                          { minimumFractionDigits: 2 }
                        )}
                      </p>
                    )}

                    <p className="text-[10px] text-slate-400 mt-1">
                      {request.status} · {formatDateTime(request.createdAt)}
                    </p>

                    {request.status === "Pendiente de aprobación" &&
                      viewerRole === "tecnico" &&
                      !isHistory && (
                        <button
                          type="button"
                          onClick={() =>
                            onRequestStatus?.(request.id, "Cancelada")
                          }
                          className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] font-extrabold text-red-600 hover:bg-red-100"
                        >
                          Cancelar petición
                        </button>
                      )}
                  </div>
                ))}

              {materialRequests.filter(
                (request) => request.reportId === report.id
              ).length === 0 && (
                <p className="rounded-xl bg-slate-50 py-6 text-center text-xs text-slate-500">
                  No se ha solicitado material para este reporte.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ACCIONES DEL TÉCNICO */}
      {viewerRole === "tecnico" && !isHistory && (
        <div className="flex flex-col items-center gap-2 px-5 pt-3 pb-6 bg-white border-t border-gray-100 flex-none">
          {actionMessage && (
            <p className="text-center text-xs font-bold text-emerald-600">
              {actionMessage}
            </p>
          )}

          <button
            type="button"
            onClick={() => void handleFotoResuelto()}
            className="flex w-full max-w-xs cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-500 hover:bg-slate-100 transition"
          >
            {fotoResuelto ? (
              <img
                src={fotoResuelto}
                alt="Evidencia"
                className="h-8 w-8 rounded object-cover"
              />
            ) : (
              <span aria-hidden="true">📷</span>
            )}

            {fotoResuelto
              ? "Cambiar foto de lo reparado"
              : "Foto de lo reparado (evidencia)"}
          </button>

          <button
            onClick={() => void handleResolve()}
            disabled={saving || report.status === "Cancelado"}
            className="w-full max-w-xs bg-[#17c3ce] text-white font-extrabold py-3 px-5 rounded-full text-sm hover:bg-[#12a8b3] transition disabled:opacity-60"
          >
            {saving ? "Guardando..." : "Marcar como resuelto"}
          </button>
        </div>
      )}

      <TabBar
        active={tab}
        onChange={onTab}
        admin={viewerRole === "admin"}
        technician={viewerRole === "tecnico"}
      />
    </>
  );
}

// ORDEN DE LOS DÍAS
const DIAS_ORDEN = [
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
  "domingo",
];

// NORMALIZAR NOMBRES DE LOS DÍAS
function normalizarDia(dia: string) {
  return dia
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// COMPONENTE DEL HORARIO PARA REPARACIÓN
function HorarioReparacionSection({
  horariosDisponibles,
  semanaActual,
}: {
  horariosDisponibles: Array<{
    dia: string;
    inicio: string;
    fin: string;
    actividad?: string;
  }>;
  semanaActual: "A" | "B" | null;
}) {
  const diasDisponibles = useMemo(() => {
    const vistos = new Set<string>();

    for (const horario of horariosDisponibles) {
      const key = normalizarDia(horario.dia);

      if (key) vistos.add(key);
    }

    return Array.from(vistos).sort((a, b) => {
      const idxA = DIAS_ORDEN.findIndex(
        (dia) => normalizarDia(dia) === a
      );

      const idxB = DIAS_ORDEN.findIndex(
        (dia) => normalizarDia(dia) === b
      );

      if (idxA === -1 && idxB === -1) {
        return a.localeCompare(b, "es");
      }

      if (idxA === -1) return 1;
      if (idxB === -1) return -1;

      return idxA - idxB;
    });
  }, [horariosDisponibles]);

  const [diaSeleccionado, setDiaSeleccionado] = useState<string>(
    () => diasDisponibles[0] ?? ""
  );

  useEffect(() => {
    if (
      diasDisponibles.length > 0 &&
      !diasDisponibles.includes(diaSeleccionado)
    ) {
      setDiaSeleccionado(diasDisponibles[0]);
    }
  }, [diasDisponibles, diaSeleccionado]);

  const horariosDelDia = useMemo(
    () =>
      horariosDisponibles.filter(
        (horario) =>
          normalizarDia(horario.dia) === diaSeleccionado
      ),
    [horariosDisponibles, diaSeleccionado]
  );

  return (
    <div className="rounded-2xl bg-slate-50/90 border border-slate-100 p-4 space-y-3">

      {/* ENCABEZADO */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-[#0e1f4d]">
            Horario para reparación
          </h3>

          <p className="text-[11px] text-slate-500 mt-1">
            Momentos en que el aula está desocupada.
          </p>
        </div>

        {semanaActual && (
          <span className="shrink-0 rounded-full bg-[#0e1f4d] px-3 py-1 text-[10px] font-extrabold text-white">
            Semana {semanaActual}
          </span>
        )}
      </div>

      {/* SELECTOR DESLIZABLE POR DÍA */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {diasDisponibles.map((dia) => {
          const activo = dia === diaSeleccionado;

          return (
            <button
              key={dia}
              type="button"
              onClick={() => setDiaSeleccionado(dia)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold capitalize transition ${
                activo
                  ? "bg-[#0e1f4d] text-white"
                  : "bg-white text-slate-600 border border-slate-200/80 hover:border-slate-300"
              }`}
            >
              {dia}
            </button>
          );
        })}
      </div>

      {/* FRANJAS DEL DÍA SELECCIONADO */}
      <div className="space-y-1.5">
        {horariosDelDia.length > 0 ? (
          horariosDelDia.map((horario, index) => (
            <div
              key={`${horario.dia}-${horario.inicio}-${index}`}
              className="flex items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 text-xs border border-slate-100"
            >
              <span className="font-extrabold text-[#0e1f4d] whitespace-nowrap">
                {horario.inicio} – {horario.fin}
              </span>

              {horario.actividad && (
                <span className="text-[11px] font-medium text-slate-500 text-right">
                  {horario.actividad}
                </span>
              )}
            </div>
          ))
        ) : (
          <p className="rounded-xl bg-white p-3 text-center text-xs text-slate-400">
            No hay horarios disponibles para este día.
          </p>
        )}
      </div>
    </div>
  );
}
