import { useState } from "react";
import { Timestamp } from "firebase/firestore";
import { NavHeader } from "@/components/layout/NavHeader";
import { TabBar } from "@/components/layout/TabBar";
import {
  PRIORITY_BADGE,
  PRIORITY_DOT,
  PRIORITY_LABELS,
  STATUS_BADGE,
} from "@/constants";
import type { MaterialRequest, Priority, Report, Role, Tab } from "@/types";
import { formatDateTime } from "@/utils/format";
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import * as XLSX from "xlsx";

type HistoryStatus = Extract<
  Report["status"],
  "Resuelto" | "En proceso" | "Pendiente"
>;
type DateFilterMode = "" | "day" | "month";
type ExportPeriod = "currentMonth" | "previousMonth" | "currentYear" | "all";

const MONTHS = Array.from({ length: 12 }, (_, month) =>
  new Date(2024, month, 1).toLocaleDateString("es-MX", { month: "long" }),
);

function formatLocalDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function HistorialScreen({
  reports,
  materialRequests,
  role,
  onDetail,
  onCancelReport,
  onTab,
  tab,
}: {
  reports: Report[];
  materialRequests: MaterialRequest[];
  role: Role;
  onDetail: (id: string) => void;
  onCancelReport?: (id: string) => Promise<void>;
  onTab: (t: Tab) => void;
  tab: Tab;
}) {
  const currentDate = new Date();
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState<HistoryStatus | "">("");
  const [priorityFilter, setPriorityFilter] = useState<Priority | "">("");
  const [dateFilterMode, setDateFilterMode] = useState<DateFilterMode>("");
  const [selectedDay, setSelectedDay] = useState("");
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [monthYear, setMonthYear] = useState(String(currentDate.getFullYear()));
  const [openReport, setOpenReport] = useState<string | null>(null);
  const [confirmReport, setConfirmReport] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [exportModalOpen, setExportModalOpen] = useState(false);

  // VERIFICAR SI UNA FECHA PERTENECE AL PERIODO SELECCIONADO
  function isWithinExportPeriod(
    timestamp: Timestamp | null,
    period: ExportPeriod,
  ) {
    if (period === "all") return true;
    if (!timestamp) return false;

    const date = timestamp.toDate();
    const now = new Date();

    if (period === "currentMonth") {
      return (
        date.getMonth() === now.getMonth() &&
        date.getFullYear() === now.getFullYear()
      );
    }

    if (period === "previousMonth") {
      const previousMonth = new Date(
        now.getFullYear(),
        now.getMonth() - 1,
        1,
      );

      return (
        date.getMonth() === previousMonth.getMonth() &&
        date.getFullYear() === previousMonth.getFullYear()
      );
    }

    return date.getFullYear() === now.getFullYear();
  }

  // CONVERTIR FECHAS PARA MOSTRARLAS EN EXCEL
  function exportDate(timestamp: Timestamp | null) {
    return timestamp
      ? timestamp.toDate().toLocaleString("es-MX")
      : "";
  }

  // GENERAR ARCHIVO EXCEL
  async function handleExportExcel(period: ExportPeriod) {
    const exportReports = reports.filter((report) =>
      isWithinExportPeriod(report.createdAt, period),
    );

    const exportRequests = materialRequests.filter((request) =>
      isWithinExportPeriod(request.createdAt, period),
    );

    // IDENTIFICAR REPORTES CERRADOS POR APOYO EXTERNO APROBADO
    const reportsWithExternalSupport = new Set(
      exportRequests
        .filter(
          (request) =>
            request.tipo === "apoyo_externo" &&
            request.status === "Aprobada" &&
            request.reportId,
        )
        .map((request) => request.reportId),
    );

    // HOJA 1: REPORTES
    const reportRows = exportReports.map((report) => ({
      Folio: report.folio || report.id,
      "Fecha de registro": exportDate(report.createdAt),
      Ubicación: report.salon,
      Categoría: report.category,
      Elemento: report.elemento,
      Prioridad: report.priority,
      Estado: report.status,
      "Forma de cierre":
        reportsWithExternalSupport.has(report.id)
          ? "Apoyo externo aprobado"
          : report.status === "Resuelto"
            ? "Resuelto por mantenimiento"
            : "",
      Docente: report.reportedBy,
      Descripción: report.description,
      "Acciones realizadas": report.acciones || "",
      Materiales: report.materiales || "",
      "Motivo pendiente": report.motivoPendiente || "",
      "Notas de avance": report.notasAvance || "",
      "Avances registrados": (report.avances ?? [])
        .map(
          (avance) =>
            `${exportDate(avance.fecha)} | ${avance.estado} | ${avance.por || ""} | ${avance.notas}${avance.motivo ? ` | Motivo: ${avance.motivo}` : ""}`,
        )
        .join("\n"),
      "Fotografía inicial": report.photoUrl || "",
      "Fotografías adicionales": (report.fotos ?? []).join("\n"),
      "Fotografía de resolución": report.fotoResuelto || "",
    }));

    // HOJA 2: SOLICITUDES DE MATERIAL Y APOYO EXTERNO
    const requestRows = exportRequests.map((request) => {
      const relatedReport = reports.find(
        (report) => report.id === request.reportId,
      );

      return {
        Tipo:
          request.tipo === "apoyo_externo"
            ? "Apoyo externo"
            : "Material",
        "Folio del reporte": relatedReport?.folio || request.reportId || "",
        Solicitud: request.material,
        Observaciones: request.observation,
        Solicitante: request.requestedBy,
        "Fecha de solicitud": exportDate(request.createdAt),
        Estado: request.status,
        "Costo estimado (MXN)":
          request.tipo === "apoyo_externo"
            ? ""
            : request.estimatedCost ?? 0,
      };
    });

    // HOJA 3: RESUMEN GENERAL
    const approvedMaterials = exportRequests.filter(
      (request) =>
        request.tipo !== "apoyo_externo" &&
        request.status === "Aprobada",
    );

    const approvedExternalSupport = exportRequests.filter(
      (request) =>
        request.tipo === "apoyo_externo" &&
        request.status === "Aprobada",
    );

    const totalExpenses = approvedMaterials.reduce(
      (total, request) => total + (request.estimatedCost ?? 0),
      0,
    );

    const summaryRows = [
      { Concepto: "Total de reportes", Cantidad: exportReports.length },
      {
        Concepto: "Reportes pendientes",
        Cantidad: exportReports.filter((r) => r.status === "Pendiente").length,
      },
      {
        Concepto: "Reportes en proceso",
        Cantidad: exportReports.filter((r) => r.status === "En proceso").length,
      },
      {
        Concepto: "Reportes resueltos",
        Cantidad: exportReports.filter((r) => r.status === "Resuelto").length,
      },
      {
        Concepto: "Reportes cancelados",
        Cantidad: exportReports.filter((r) => r.status === "Cancelado").length,
      },
      {
        Concepto: "Solicitudes de material",
        Cantidad: exportRequests.filter(
          (r) => r.tipo !== "apoyo_externo",
        ).length,
      },
      {
        Concepto: "Materiales aprobados",
        Cantidad: approvedMaterials.length,
      },
      {
        Concepto: "Apoyos externos aprobados",
        Cantidad: approvedExternalSupport.length,
      },
      {
        Concepto: "Gasto estimado en materiales (MXN)",
        Cantidad: totalExpenses,
      },
    ];

   // EVITAR QUE UNA CELDA SUPERE EL LÍMITE DE EXCEL
const safeReportRows = reportRows.map((row) =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      typeof value === "string"
        ? value.slice(0, 32767)
        : value,
    ]),
  ),
);

const safeRequestRows = requestRows.map((row) =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      typeof value === "string"
        ? value.slice(0, 32767)
        : value,
    ]),
  ),
);

// CREAR LIBRO DE EXCEL
const workbook = XLSX.utils.book_new();

const reportSheet = XLSX.utils.json_to_sheet(safeReportRows);
const requestSheet = XLSX.utils.json_to_sheet(safeRequestRows);
const summarySheet = XLSX.utils.json_to_sheet(summaryRows);

    // ACTIVAR FILTROS Y AJUSTAR COLUMNAS
    for (const [sheet, rows] of [
      [reportSheet, reportRows],
      [requestSheet, requestRows],
    ] as const) {
      if (rows.length > 0) {
        sheet["!autofilter"] = {
          ref: sheet["!ref"] || "A1",
        };
      }

      sheet["!cols"] = Object.keys(rows[0] || {}).map((key) => ({
        wch: Math.min(Math.max(key.length + 4, 16), 35),
      }));
    }

    summarySheet["!cols"] = [
      { wch: 42 },
      { wch: 20 },
    ];

    XLSX.utils.book_append_sheet(workbook, reportSheet, "Reportes");
    XLSX.utils.book_append_sheet(workbook, requestSheet, "Solicitudes");
    XLSX.utils.book_append_sheet(workbook, summarySheet, "Resumen");

    const periodNames: Record<ExportPeriod, string> = {
      currentMonth: "Este_mes",
      previousMonth: "Mes_anterior",
      currentYear: "Este_ano",
      all: "Todo_el_historial",
    };
    //AQUI

    // NOMBRE DEL ARCHIVO
    const fileName = `RFM_BUHSAP_${periodNames[period]}.xlsx`;

    try {
      if (Capacitor.isNativePlatform()) {
        // GENERAR EXCEL EN BASE64 PARA EL CELULAR
        const excelBase64 = XLSX.write(workbook, {
          bookType: "xlsx",
          type: "base64",
        });

        // GUARDAR ARCHIVO TEMPORALMENTE EN EL DISPOSITIVO
        const file = await Filesystem.writeFile({
          path: fileName,
          data: excelBase64,
          directory: Directory.Cache,
        });

        // ABRIR OPCIONES PARA COMPARTIR O GUARDAR

      await Share.share({
        title: "Reporte Excel RFM BUHSAP",
        text: "Archivo de reportes de mantenimiento RFM BUHSAP",
        files: [file.uri],
        dialogTitle: "Compartir o guardar archivo Excel",
      });

      } else {
        // DESCARGA NORMAL EN COMPUTADORA
        XLSX.writeFile(workbook, fileName);
      }

      setExportModalOpen(false);
    } catch (error) {
      console.error("Error al exportar Excel:", error);
      alert("No se pudo generar o compartir el archivo Excel. Inténtalo nuevamente.");
    }
  }

  async function handleConfirmCancel() {
    if (!confirmReport || !onCancelReport || cancelling) return;
    setCancelling(true);
    setCancelError("");
    try {
      await onCancelReport(confirmReport);
      setConfirmReport(null);
    } catch (error) {
      console.error("Error al cancelar el reporte:", error);
      setCancelError("No se pudo cancelar el reporte. Inténtalo nuevamente.");
    } finally {
      setCancelling(false);
    }
  }

  const isCurrentMonth = (timestamp: Timestamp | null) => {
    if (!timestamp) return true;
    const date = timestamp.toDate();
    return (
      date.getMonth() === currentDate.getMonth() &&
      date.getFullYear() === currentDate.getFullYear()
    );
  };
  const visibleReports = reports.filter((report) => report.status !== "Cancelado");
  const monthlyReports = visibleReports.filter(
    (report) =>
      report.status === "Resuelto" &&
      isCurrentMonth(report.createdAt),
  );
  const monthlyPurchases = materialRequests.filter(
    (request) =>
      request.status === "Aprobada" &&
      request.tipo !== "apoyo_externo" &&
      isCurrentMonth(request.createdAt),
  );
  const totalExpenses = monthlyPurchases.reduce(
    (total, request) => total + (request.estimatedCost ?? 0),
    0,
  );

  const normalizedSearch = searchText.trim().toLocaleLowerCase("es-MX");
  const filteredReports = visibleReports.filter((report) => {
    const searchMatches =
      !normalizedSearch ||
      [
        report.folio,
        report.salon,
        report.category,
        report.reportedBy,
        report.elemento,
        report.description,
      ]
        .filter(Boolean)
        .some((value) =>
          value!.toLocaleLowerCase("es-MX").includes(normalizedSearch),
        );
    const statusMatches = !statusFilter || report.status === statusFilter;
    const priorityMatches =
      !priorityFilter || report.priority === priorityFilter;

    let dateMatches = true;
    if (dateFilterMode === "day" && selectedDay) {
      dateMatches =
        report.createdAt !== null &&
        formatLocalDate(report.createdAt.toDate()) === selectedDay;
    } else if (
      dateFilterMode === "month" &&
      selectedMonth !== null &&
      monthYear.trim() !== "" &&
      Number.isInteger(Number(monthYear))
    ) {
      dateMatches =
        report.createdAt !== null &&
        report.createdAt.toDate().getMonth() === selectedMonth &&
        report.createdAt.toDate().getFullYear() === Number(monthYear);
    }

    return searchMatches && statusMatches && priorityMatches && dateMatches;
  });

  return (
    <>
      <NavHeader />
      <div className="flex-1 overflow-y-auto bg-[#f4f6fb] px-4 pt-5 pb-4 scrollbar-hide">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-base font-extrabold text-[#0e1f4d]">
            Historial de reportes
          </h2>
          {role === "admin" && (
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-[11px] font-extrabold text-white shadow-sm transition hover:bg-emerald-500"
            >
              <span aria-hidden="true">↓</span> Descargar excel
            </button>
          )}
        </div>

        <label className="group mb-3 flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm transition focus-within:border-[#17c3ce]">
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            className="block h-4 w-4 flex-none text-slate-400 transition-colors group-focus-within:text-[#17c3ce]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4-4" />
          </svg>
          <input
            type="text"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Buscar por folio, aula, categoría o usuario..."
            aria-label="Buscar reportes"
            className="min-w-0 flex-1 border-0 bg-transparent text-xs text-[#0e1f4d] outline-none ring-0 placeholder:text-slate-400 focus:border-0 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0"
          />
        </label>

        <div className="mb-3">
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-[11px] font-bold text-slate-600">
              Filtrar por:
            </span>
            <div className="grid min-w-0 flex-1 grid-cols-3 gap-2">
              <div className="relative min-w-0">
                <select
                  aria-label="Estado"
                  value={statusFilter}
                  onChange={(event) =>
                    setStatusFilter(event.target.value as HistoryStatus | "")
                  }
                  className="w-full min-w-0 appearance-none rounded-xl border border-slate-200 bg-white px-2 py-2.5 text-left text-[10px] font-bold text-[#0e1f4d] shadow-sm transition hover:border-[#17c3ce]/60 focus:border-[#17c3ce] focus:outline-none focus:ring-0"
                >
                  <option value="">Estado</option>
                  <option value="Resuelto">Resuelto</option>
                  <option value="En proceso">En proceso</option>
                  <option value="Pendiente">Pendiente</option>
                </select>
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[#17c3ce]"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M5.22 7.47a.75.75 0 0 1 1.06 0L10 11.19l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 8.53a.75.75 0 0 1 0-1.06Z"
                    clipRule="evenodd"
                  />
                </svg>
              </div>
              <div className="relative min-w-0">
                <select
                  aria-label="Prioridad"
                  value={priorityFilter}
                  onChange={(event) =>
                    setPriorityFilter(event.target.value as Priority | "")
                  }
                  className="w-full min-w-0 appearance-none rounded-xl border border-slate-200 bg-white px-2 py-2.5 text-left text-[10px] font-bold text-[#0e1f4d] shadow-sm transition hover:border-[#17c3ce]/60 focus:border-[#17c3ce] focus:outline-none focus:ring-0"
                >
                  <option value="">Prioridad</option>
                  <option value="Baja">Baja</option>
                  <option value="Media">Media</option>
                  <option value="Urgente">Urgente</option>
                </select>
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[#17c3ce]"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M5.22 7.47a.75.75 0 0 1 1.06 0L10 11.19l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 8.53a.75.75 0 0 1 0-1.06Z"
                    clipRule="evenodd"
                  />
                </svg>
              </div>
              <div className="relative min-w-0">
                <select
                  aria-label="Fecha"
                  value={dateFilterMode}
                  onChange={(event) =>
                    setDateFilterMode(event.target.value as DateFilterMode)
                  }
                  className="w-full min-w-0 appearance-none rounded-xl border border-slate-200 bg-white px-2 py-2.5 text-left text-[10px] font-bold text-[#0e1f4d] shadow-sm transition hover:border-[#17c3ce]/60 focus:border-[#17c3ce] focus:outline-none focus:ring-0"
                >
                  <option value="">Fecha</option>
                  <option value="day">Día</option>
                  <option value="month">Mes</option>
                </select>
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[#17c3ce]"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M5.22 7.47a.75.75 0 0 1 1.06 0L10 11.19l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 8.53a.75.75 0 0 1 0-1.06Z"
                    clipRule="evenodd"
                  />
                </svg>
              </div>
            </div>
          </div>

          {dateFilterMode === "day" && (
            <div className="mt-2">
              <label htmlFor="history-day-filter" className="sr-only">
                Elegir día
              </label>
              <input
                id="history-day-filter"
                type="date"
                value={selectedDay}
                onChange={(event) => setSelectedDay(event.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-[#0e1f4d]"
              />
            </div>
          )}

          {dateFilterMode === "month" && (
            <div className="mt-2 rounded-xl border border-slate-200 bg-white p-3">
              <label
                htmlFor="history-year-filter"
                className="mb-2 block text-[11px] font-bold text-[#0e1f4d]"
              >
                Año
              </label>
              <input
                id="history-year-filter"
                type="number"
                min="1"
                step="1"
                value={monthYear}
                onChange={(event) => setMonthYear(event.target.value)}
                className="mb-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-[#0e1f4d]"
              />
              <div className="grid grid-cols-3 gap-2">
                {MONTHS.map((month, index) => (
                  <button
                    key={month}
                    type="button"
                    onClick={() => setSelectedMonth(index)}
                    aria-pressed={selectedMonth === index}
                    className={`rounded-lg px-2 py-2 text-xs font-semibold capitalize transition ${
                      selectedMonth === index
                        ? "bg-[#17c3ce] text-white"
                        : "bg-slate-50 text-[#0e1f4d] hover:bg-slate-100"
                    }`}
                  >
                    {month}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2">
          {filteredReports.map((report) => (
            <div
              key={report.id}
              className="flex items-start gap-2 rounded-2xl border border-gray-100 bg-white px-4 py-3 shadow-sm transition hover:border-[#17c3ce]/50"
            >
              <button
                type="button"
                onClick={() => onDetail(report.id)}
                className="flex min-w-0 flex-1 items-start gap-3 text-left"
              >
                <span
                  className={`mt-0.5 h-3 w-3 flex-none rounded-full ${PRIORITY_DOT[report.priority]}`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-xs font-extrabold ${PRIORITY_BADGE[report.priority]}`}
                    >
                      {PRIORITY_LABELS[report.priority]}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_BADGE[report.status]}`}
                    >
                      {report.status}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm font-semibold leading-snug text-[#0e1f4d]">
                    {report.elemento} · {report.salon}
                  </p>
                  <p className="mt-0.5 text-xs text-gray-400">
                    {formatDateTime(report.createdAt)}
                  </p>
                </div>
              </button>
              {role === "docente" &&
                report.status !== "Resuelto" &&
                report.status !== "Cancelado" &&
                onCancelReport && (
                  <div className="relative flex-none">
                    <button
                      type="button"
                      aria-label={`Opciones del reporte ${report.folio ?? report.id}`}
                      aria-haspopup="menu"
                      aria-expanded={openReport === report.id}
                      onClick={() =>
                        setOpenReport((openId) =>
                          openId === report.id ? null : report.id,
                        )
                      }
                      className="h-7 w-7 rounded-lg text-xl font-extrabold leading-none text-slate-400 transition hover:bg-slate-100 hover:text-[#0e1f4d]"
                    >
                      ⋮
                    </button>
                    {openReport === report.id && (
                      <div
                        role="menu"
                        className="absolute right-0 top-8 z-10 min-w-36 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenReport(null);
                            setCancelError("");
                            setConfirmReport(report.id);
                          }}
                          className="w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-xs font-extrabold text-red-600 transition hover:bg-red-50"
                        >
                          Cancelar reporte
                        </button>
                      </div>
                    )}
                  </div>
                )}
            </div>
          ))}
          {filteredReports.length === 0 && (
            <div className="py-12 text-center text-sm text-gray-400">
              No hay reportes que coincidan con los filtros
            </div>
          )}
        </div>
      </div>
      <TabBar
        active={tab}
        onChange={onTab}
        admin={role === "admin"}
        technician={role === "tecnico"}
      />
      {confirmReport && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0e1f4d]/40 p-5">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cancel-history-report-title"
            className="w-full rounded-2xl bg-white p-5 shadow-xl"
          >
            <h3
              id="cancel-history-report-title"
              className="text-base font-extrabold text-[#0e1f4d]"
            >
              ¿Cancelar este reporte?
            </h3>
            <p className="mt-2 text-xs text-slate-500">
              Esta acción retirará el reporte de tu lista.
            </p>
            {cancelError && (
              <p role="alert" className="mt-3 text-xs font-semibold text-red-600">
                {cancelError}
              </p>
            )}
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setConfirmReport(null)}
                className="rounded-xl border border-slate-200 py-2.5 text-xs font-extrabold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleConfirmCancel()}
                className="rounded-xl bg-red-600 py-2.5 text-xs font-extrabold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {cancelling ? "Cancelando..." : "Cancelar reporte"}
              </button>
            </div>
          </div>
        </div>
      )}
      {exportModalOpen && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0e1f4d]/50 p-5">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-excel-title"
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
          >
            <h3
              id="export-excel-title"
              className="text-base font-extrabold text-[#0e1f4d]"
            >
              Descargar historial
            </h3>

            <p className="mt-2 text-xs text-slate-500">
              Selecciona el periodo que deseas incluir en el archivo Excel.
              Se exportarán todos los registros, sin aplicar los filtros de pantalla.
            </p>

            <div className="mt-5 space-y-2">
              <button
                type="button"
                onClick={() => handleExportExcel("currentMonth")}
                className="w-full rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-bold text-[#0e1f4d] transition hover:border-[#17c3ce] hover:bg-cyan-50"
              >
                Este mes
              </button>

              <button
                type="button"
                onClick={() => handleExportExcel("previousMonth")}
                className="w-full rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-bold text-[#0e1f4d] transition hover:border-[#17c3ce] hover:bg-cyan-50"
              >
                Mes anterior
              </button>

              <button
                type="button"
                onClick={() => handleExportExcel("currentYear")}
                className="w-full rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-bold text-[#0e1f4d] transition hover:border-[#17c3ce] hover:bg-cyan-50"
              >
                Todo el año actual
              </button>

              <button
                type="button"
                onClick={() => handleExportExcel("all")}
                className="w-full rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-bold text-[#0e1f4d] transition hover:border-[#17c3ce] hover:bg-cyan-50"
              >
                Todo el historial
              </button>
            </div>

            <button
              type="button"
              onClick={() => setExportModalOpen(false)}
              className="mt-4 w-full rounded-xl bg-slate-100 py-2.5 text-xs font-extrabold text-slate-600 transition hover:bg-slate-200"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </>
  );
}
