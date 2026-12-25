import { useEffect, useId, useRef, useState } from 'react'
import { normalizeQuoteBranchCode } from '../lib/quoteBranches'
import { supabase } from '../lib/supabase'

type BranchOption = { code: string; name: string }

type ProfileBranchPickerProps = {
  value: string[]
  onChange: (branches: string[]) => void
  disabled: boolean
  label?: string
  placeholder?: string
  single?: boolean
  customerNumber?: string
}

export function ProfileBranchPicker({ value, onChange, disabled, label = 'Assigned branches', single = false, customerNumber, placeholder = 'Search by branch number or name' }: ProfileBranchPickerProps) {
  const inputId = useId()
  const resultsId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [options, setOptions] = useState<BranchOption[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!supabase) {
      setFailed(true)
      return
    }

    let active = true
    const request = customerNumber
      ? supabase.rpc('list_deshazo_quote_menu_customer_branches', { p_customer_number: customerNumber })
      : supabase.rpc('list_deshazo_profile_branches')
    void request.then(({ data, error }) => {
      if (!active) return
      if (error) setFailed(true)
      else setOptions(data ?? [])
    })
    return () => { active = false }
  }, [customerNumber])

  const selectedCodes = new Set(value.map(normalizeQuoteBranchCode))
  const search = query.trim().toLowerCase()
  const matches = (options ?? []).filter(({ code, name }) =>
    !selectedCodes.has(code) && `${code} ${name}`.toLowerCase().includes(search),
  )
  const selectBranch = (code: string) => {
    if (selectedCodes.has(code)) return

    onChange(single ? [code] : [...value, code])
    setQuery('')
    inputRef.current?.focus()
    setOpen(false)
  }

  return (
    <div
      className="space-y-2"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <label htmlFor={inputId} className="text-[11px] font-black uppercase tracking-[0.08em] text-[rgba(21,24,33,0.58)]">
        {label}
      </label>
      {selectedCodes.size > 0 ? (
        <ul aria-label="Selected branches" className="flex flex-wrap gap-1.5">
          {[...selectedCodes].map((code) => (
            <li key={code} className="inline-flex items-center gap-1 rounded-full border border-[#c7d1e2] bg-[var(--deshazo-surface)] pl-2.5 pr-1 text-xs font-semibold">
              {code}
              <button
                type="button"
                aria-label={`Remove ${code}`}
                disabled={disabled}
                onClick={() => {
                  onChange(value.filter((branch) => normalizeQuoteBranchCode(branch) !== code))
                  inputRef.current?.focus()
                }}
                className="rounded-full px-1.5 py-0.5 text-base leading-none hover:bg-[#dce6f8]"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <input
        ref={inputRef}
        id={inputId}
        type="search"
        value={query}
        placeholder={placeholder}
        autoComplete="off"
        aria-controls={open ? resultsId : undefined}
        disabled={disabled}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.currentTarget.value)
          setOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open) {
            event.stopPropagation()
            setOpen(false)
          }
          if (event.key === 'Enter' && open) {
            event.preventDefault()
            if (matches.length === 1) selectBranch(matches[0].code)
          }
        }}
        className="h-10 w-full rounded-xl border border-[var(--deshazo-border)] bg-white px-3 text-sm outline-none focus:border-[var(--deshazo-blue)]"
      />
      {open && !disabled ? (
        <div id={resultsId} className="max-h-40 overflow-y-auto rounded-lg border border-[var(--deshazo-border)] bg-white">
          {matches.length ? (
            <ul aria-label="Available branches">
              {matches.map(({ code, name }) => (
                <li key={code}>
                  <button
                    type="button"
                    // Keep the search focused until the click selects this result.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectBranch(code)}
                    className="block w-full px-3 py-2 text-left text-sm font-semibold hover:bg-[#eef4ff] focus-visible:bg-[#eef4ff]"
                  >
                    {code}{name ? ` ${name}` : ''}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="px-3 py-2 text-sm">
              {failed ? 'Unable to load branch choices.' : options === null ? 'Loading branches…' : 'No matching branches.'}
            </p>
          )}
        </div>
      ) : null}
    </div>
  )
}
