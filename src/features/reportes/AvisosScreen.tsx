import { useState, type FormEvent } from "react"
import { NavHeader } from "@/components/layout/NavHeader"
import { TabBar } from "@/components/layout/TabBar"
import type { MaterialRequest, Role, Tab, WorkNotice } from "@/types"
import { formatDateTime } from "@/utils/format"

type NewWorkNotice = Pick<WorkNotice, "place" | "time" | "activity" | "materials">
export function AvisosScreen({
  notices,
  requests,
  spaces,
  role,
  currentUserId,
  onCreateNotice,
  onCancelNotice,
  onBack,
  onTab,
  tab,
}: {
  notices: WorkNotice[]
  requests: MaterialRequest[]
  spaces: string[]
  role: Role
  currentUserId: string
  onCreateNotice: (notice: NewWorkNotice) => Promise<void>
  onCancelNotice: (id: string) => Promise<void>
  onBack: () => void
  onTab: (t: Tab) => void
  tab: Tab
}) {
  const [place, setPlace] = useState("")
  const [time, setTime] = useState("")
  const [activity, setActivity] = useState("")
  const [materials, setMaterials] = useState("")
  const [formOpen, setFormOpen] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [confirmNoticeId, setConfirmNoticeId] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState("")
  const visibleNotices = (
    role === "tecnico"
      ? notices.filter((notice) => notice.createdByUid === currentUserId)
      : notices
  ).sort(
    (a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0),
  )
  const displayedNotices =
    role === "tecnico" && !showAll ? visibleNotices.slice(0, 3) : visibleNotices
  const noticeToCancel = visibleNotices.find(
    (notice) => notice.id === confirmNoticeId,
  )

  async function submitNotice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleanPlace = place.trim()
    const cleanActivity = activity.trim()
    if (
      !cleanPlace ||
      !spaces.includes(cleanPlace) ||
      !time ||
      !cleanActivity
    ) {
      setError(
        "Selecciona un lugar registrado y completa la hora y el trabajo.",
      )
      return
    }
    setSaving(true)
    setError("")

    try {
      await onCreateNotice({
        place: cleanPlace,
        time,
        activity: cleanActivity,
        materials: materials.trim() || undefined,
      })
      setPlace("")
      setTime("")
      setActivity("")
      setMaterials("")
      setFormOpen(false)
    } catch (saveError) {
      console.error("Error al publicar el aviso de trabajo:", saveError)
      setError("No se pudo publicar el aviso. Inténtalo nuevamente.")
    } finally {
      setSaving(false)
    }
  }

  async function confirmCancelNotice() {
    if (!confirmNoticeId || cancelling) return
    setCancelling(true)
    setCancelError("")

    try {
      await onCancelNotice(confirmNoticeId)
      setConfirmNoticeId(null)
    } catch (cancelNoticeError) {
      console.error("Error al cancelar el aviso de trabajo:", cancelNoticeError)
      setCancelError("No se pudo cancelar el aviso. Inténtalo nuevamente.")
    } finally {
      setCancelling(false)
    }
  }

  return (
    <>
      <NavHeader />
      <div className="min-h-0 flex-1 overflow-y-auto bg-[#f4f6fb] px-4 py-5">
        <p className="mb-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#17c3ce]">
          Trabajos en el colegio
        </p>

        {role === "tecnico" && (
          <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h1 className="text-sm font-extrabold text-[#0e1f4d]">
              ¿Trabajarás en algún lugar?
            </h1>
            <button
              type="button"
              onClick={() => {
                setError("")

                setFormOpen(true)
              }}
              className="mt-3 w-full rounded-full bg-[#17c3ce] py-3 text-sm font-extrabold text-white transition hover:bg-[#12a8b3]"
            >
              Publicar aviso
            </button>
          </section>
        )}

        <section className="space-y-3">
          <h1 className="text-sm font-extrabold text-[#0e1f4d]">
            Avisos publicados
          </h1>
          {displayedNotices.map((notice) => {
            const materialRequest = requests.find(
              (request) => request.workNoticeId === notice.id,
            )

            const isCancelled = notice.status === "Cancelado"

            return role === "tecnico" ? (
              <article
                key={notice.id}
                className={`relative rounded-2xl border bg-white p-3 pr-12 shadow-sm ${
                  isCancelled
                    ? "border-slate-200 opacity-70"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="min-w-0 truncate text-sm font-extrabold text-[#0e1f4d]">
                    {notice.place}
                  </h3>
                  <span className="shrink-0 rounded-full bg-cyan-50 px-2 py-1 text-[10px] font-extrabold text-cyan-800">
                    {notice.time}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-snug text-slate-600">
                  {notice.activity}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {isCancelled && (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                      Cancelado
                    </span>
                  )}
                  {notice.materials && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      Material solicitado
                      {materialRequest ? ` · ${materialRequest.status}` : ""}
                    </span>
                  )}
                  <span className="text-[10px] font-semibold text-slate-400">
                    {formatDateTime(notice.createdAt)}
                  </span>
                </div>
                {!isCancelled && (
                  <div className="absolute right-2 top-2">
                    <button
                      type="button"
                      aria-label={`Opciones del aviso en ${notice.place}`}
                      aria-haspopup="menu"
                      aria-expanded={openMenuId === notice.id}
                      onClick={() =>
                        setOpenMenuId((openId) =>
                          openId === notice.id ? null : notice.id,
                        )
                      }
                      className="h-8 w-8 rounded-lg text-xl font-extrabold leading-none text-slate-400 transition hover:bg-slate-100 hover:text-[#0e1f4d]"
                    >
                      ⋮
                    </button>
                    {openMenuId === notice.id && (
                      <div
                        role="menu"
                        className="absolute right-0 top-9 z-10 min-w-36 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null)

                            setCancelError("")

                            setConfirmNoticeId(notice.id)
                          }}
                          className="w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-xs font-extrabold text-red-600 transition hover:bg-red-50"
                        >
                          Cancelar aviso
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            ) : (
              <article
                key={notice.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="min-w-0 text-sm font-extrabold text-[#0e1f4d]">
                    {notice.place}
                  </h3>
                  <span className="shrink-0 rounded-full bg-cyan-50 px-2.5 py-1 text-[10px] font-extrabold text-cyan-800">
                    {notice.time}
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
                  {notice.activity}
                </p>
                {notice.materials && (
                  <div className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                    <p className="font-extrabold">Material solicitado</p>
                    <p className="mt-1 whitespace-pre-wrap">
                      {notice.materials}
                    </p>
                    {materialRequest && (
                      <p className="mt-2 font-bold">
                        Estado para administración: {materialRequest.status}
                      </p>
                    )}
                  </div>
                )}
                {isCancelled && (
                  <p className="mt-2 text-xs font-bold text-red-700">
                    Aviso cancelado
                  </p>
                )}
                <p className="mt-3 text-[10px] font-semibold text-slate-400">
                  Publicado por {notice.createdBy} ·{" "}
                  {formatDateTime(notice.createdAt)}
                </p>
              </article>
            )
          })}
          {visibleNotices.length === 0 && (
            <p className="rounded-2xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-400">
              Aún no hay avisos publicados.
            </p>
          )}
          {role === "tecnico" && visibleNotices.length > 3 && (
            <button
              type="button"
              onClick={() => setShowAll((expanded) => !expanded)}
              className="w-full rounded-full border border-[#17c3ce] bg-[#17c3ce]/10 py-2.5 text-xs font-extrabold text-[#0e1f4d] transition hover:bg-[#17c3ce]/20"
            >
              {showAll ? "Ver menos" : "Ver más"}
            </button>
          )}
        </section>
      </div>
      <TabBar
        active={tab}
        onChange={onTab}
        admin={role === "admin"}
        technician={role === "tecnico"}
      />

      {formOpen && role === "tecnico" && (
        <div className="absolute inset-0 z-20 flex items-end overflow-y-auto bg-[#0e1f4d]/40 p-3 sm:items-center sm:justify-center">
          <form
            onSubmit={(event) => void submitNotice(event)}
            className="my-auto max-h-full w-full space-y-3 overflow-y-auto rounded-[26px] bg-white p-5 shadow-xl sm:max-w-md"
          >
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#17c3ce]">
                Aviso general
              </p>
              <h2 className="mt-1 text-lg font-extrabold text-[#0e1f4d]">
                Publicar aviso
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="min-w-0 block text-xs font-bold text-slate-600">
                Lugar
                <select
                  value={place}
                  onChange={(event) => setPlace(event.target.value)}
                  required
                  disabled={spaces.length === 0}
                  className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2.5 text-sm font-normal text-slate-700 focus:border-[#17c3ce] focus:outline-none"
                >
                  <option value="" disabled>
                    {spaces.length === 0 ? "Sin espacios" : "Selecciona"}
                  </option>
                  {spaces.map((space) => (
                    <option key={space} value={space}>
                      {space}
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-0 block text-xs font-bold text-slate-600">
                Hora
                <input
                  type="time"
                  value={time}
                  onChange={(event) => setTime(event.target.value)}
                  required
                  className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2.5 text-sm font-normal text-slate-700 focus:border-[#17c3ce] focus:outline-none"
                />
              </label>
            </div>
            <label className="block text-xs font-bold text-slate-600">
              ¿Qué trabajo realizarás?
              <textarea
                value={activity}
                onChange={(event) => setActivity(event.target.value)}
                maxLength={1000}
                required
                rows={3}
                placeholder="Describe el trabajo que realizarás"
                className="mt-1 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-700 focus:border-[#17c3ce] focus:outline-none"
              />
            </label>
            <label className="block text-xs font-bold text-slate-600">
              ¿Necesitas solicitar materiales? (opcional)
              <textarea
                value={materials}
                onChange={(event) => setMaterials(event.target.value)}
                maxLength={500}
                rows={2}
                placeholder="Materiales que necesitas solicitar al administrador"
                className="mt-1 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-700 focus:border-[#17c3ce] focus:outline-none"
              />
              <span className="mt-1 block font-normal text-slate-400">
                Al indicar materiales se enviará una solicitud pendiente al
                administrador.
              </span>
            </label>
            {error && (
              <p
                role="alert"
                className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700"
              >
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-full bg-[#17c3ce] py-3 text-sm font-extrabold text-white transition hover:bg-[#12a8b3] disabled:opacity-50"
            >
              {saving ? "Publicando..." : "Publicar aviso"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setFormOpen(false)}
              className="w-full rounded-full border border-slate-200 py-3 text-sm font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
            >
              Cancelar
            </button>
          </form>
        </div>
      )}

      {confirmNoticeId && noticeToCancel && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0e1f4d]/40 p-5">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cancel-work-notice-title"
            className="w-full rounded-2xl bg-white p-5 shadow-xl sm:max-w-md"
          >
            <h2
              id="cancel-work-notice-title"
              className="text-base font-extrabold text-[#0e1f4d]"
            >
              ¿Cancelar este aviso?
            </h2>
            <p className="mt-2 text-xs text-slate-500">
              Se cancelará el aviso para {noticeToCancel.place}. Las solicitudes
              de material que sigan pendientes también se cancelarán.
            </p>
            {cancelError && (
              <p
                role="alert"
                className="mt-3 text-xs font-semibold text-red-600"
              >
                {cancelError}
              </p>
            )}
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setConfirmNoticeId(null)}
                className="rounded-xl border border-slate-200 py-2.5 text-xs font-extrabold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void confirmCancelNotice()}
                className="rounded-xl bg-red-600 py-2.5 text-xs font-extrabold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {cancelling ? "Cancelando..." : "Cancelar aviso"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
