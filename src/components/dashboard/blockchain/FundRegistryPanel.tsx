'use client'

import { useState, useEffect, useMemo } from 'react'
import { ethers } from 'ethers'
import { SHARED_ADDRESS_KEYS, useSharedAddress } from '@/hooks/useSharedAddress'
import {
  REGISTRY_FULL_ABI,
  shortAddress,
  normaliseError,
  emptyRegistryFundInfo,
  formatRegistryTimestamp,
  type RegistryFundInfo,
  type ArtifactEntry,
} from './constants'

export default function FundRegistryPanel({
  initialArtifacts = {},
  rpcUrl,
  pkInput,
  adminAddress,
}: {
  initialArtifacts?: Record<string, ArtifactEntry>
  rpcUrl: string
  pkInput: string
  adminAddress: string
}) {
  const registryAbi = useMemo(
    () => initialArtifacts.FundRegistry?.abi || REGISTRY_FULL_ABI,
    [initialArtifacts]
  )

  const [providerState, setProviderState] = useState<ethers.JsonRpcProvider | null>(null)
  const [signerState, setSignerState] = useState<ethers.Wallet | null>(null)
  const [signerAddress, setSignerAddress] = useState<string | null>(null)
  const [registryAddress, setRegistryAddress] = useSharedAddress(
    SHARED_ADDRESS_KEYS.registryAddress,
    process.env.NEXT_PUBLIC_REGISTRY_ADDRESS || ''
  )
  const [regStatus, setRegStatus] = useState('Idle')
  const [activityLog, setActivityLog] = useState('')

  // Per-section loading states
  const [connectingLoading, setConnectingLoading] = useState(false)
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [deployerLoading, setDeployerLoading] = useState(false)
  const [registerLoading, setRegisterLoading] = useState(false)
  const [fundLookupLoading, setFundLookupLoading] = useState(false)
  const [discoveryLoading, setDiscoveryLoading] = useState(false)

  // Per-section inline error messages
  const [connectionError, setConnectionError] = useState('')
  const [overviewError, setOverviewError] = useState('')
  const [deployerError, setDeployerError] = useState('')
  const [registerError, setRegisterError] = useState('')
  const [fundLookupError, setFundLookupError] = useState('')
  const [discoveryError, setDiscoveryError] = useState('')

  const [ownerAddress, setOwnerAddress] = useState('')
  const [fundCount, setFundCount] = useState(0)
  const [activeFunds, setActiveFunds] = useState<string[]>([])
  const [paginatedFunds, setPaginatedFunds] = useState<string[]>([])
  const [managerFunds, setManagerFunds] = useState<string[]>([])
  const [selectedFundInfo, setSelectedFundInfo] = useState<RegistryFundInfo>(emptyRegistryFundInfo())
  const [selectedFundVault, setSelectedFundVault] = useState('')

  const [deployerAddress, setDeployerAddress] = useState(adminAddress)
  const [deployerAuthorised, setDeployerAuthorised] = useState<boolean | null>(null)

  const [sharedFactoryAddress] = useSharedAddress(SHARED_ADDRESS_KEYS.factoryAddress, '')

  useEffect(() => {
    if (adminAddress && !deployerAddress) setDeployerAddress(adminAddress)
  }, [adminAddress]) // eslint-disable-line react-hooks/exhaustive-deps

  const [managerQueryAddress, setManagerQueryAddress] = useState('')
  const [paginationOffset, setPaginationOffset] = useState(0)
  const [paginationLimit, setPaginationLimit] = useState(10)

  const [registerVault, setRegisterVault] = useState('')
  const [registerComptroller, setRegisterComptroller] = useState('')
  const [registerManager, setRegisterManager] = useState('')
  const [registerDenomination, setRegisterDenomination] = useState('')
  const [registerFundName, setRegisterFundName] = useState('')
  const [registerShareSymbol, setRegisterShareSymbol] = useState('')

  function appendLog(message: string) { setActivityLog(prev => prev + message + '\n') }

  useEffect(() => {
    setProviderState(null); setSignerState(null); setSignerAddress(null)
  }, [rpcUrl, pkInput])

  async function getLocalConnection() {
    const privateKey = pkInput.trim()
    if (!privateKey) throw new Error('Private key is required (configure in Blockchain Setup)')
    const provider = providerState ?? new ethers.JsonRpcProvider(rpcUrl)
    await provider.getNetwork()
    const signer = signerState ?? new ethers.Wallet(privateKey, provider)
    const address = signerAddress ?? (await signer.getAddress())
    if (providerState !== provider) setProviderState(provider)
    if (signerState !== signer) setSignerState(signer)
    if (signerAddress !== address) setSignerAddress(address)
    return { provider, signer, address }
  }

  async function getRegistryContract() {
    if (!registryAddress.trim()) throw new Error('Registry address is required')
    const { provider, signer, address } = await getLocalConnection()
    const registry = new ethers.Contract(registryAddress.trim(), registryAbi, signer)
    return { provider, signer, address, registry }
  }

  async function connectLocalSigner() {
    try {
      setConnectingLoading(true); setConnectionError('')
      const { address } = await getLocalConnection()
      setRegStatus(`Connected (PK): ${address}`)
      appendLog(`Connected as ${address}`)
      if (registryAddress.trim()) {
        try {
          const registry = new ethers.Contract(registryAddress.trim(), registryAbi, signerState ?? new ethers.Wallet(pkInput.trim(), providerState ?? new ethers.JsonRpcProvider(rpcUrl)))
          const [owner, countRaw, active] = await Promise.all([registry.owner(), registry.getFundCount(), registry.getActiveFunds()])
          setOwnerAddress(owner); setFundCount(Number(countRaw)); setActiveFunds([...active])
          appendLog('Registry overview refreshed')
          setRegStatus('Connected & registry overview loaded')
        } catch (overviewErr) {
          appendLog(`Connected, but overview refresh failed: ${normaliseError(overviewErr)}`)
          setOverviewError(normaliseError(overviewErr))
        }
      }
    } catch (error) {
      const msg = normaliseError(error); setConnectionError(msg); setRegStatus(`Connection failed: ${msg}`)
    } finally { setConnectingLoading(false) }
  }

  function clearConnection() { setProviderState(null); setSignerState(null); setSignerAddress(null); setRegStatus('Local signer cleared') }

  async function refreshRegistryOverview() {
    try {
      setOverviewLoading(true); setOverviewError('')
      const { registry } = await getRegistryContract()
      const [owner, countRaw, active] = await Promise.all([registry.owner(), registry.getFundCount(), registry.getActiveFunds()])
      setOwnerAddress(owner); setFundCount(Number(countRaw)); setActiveFunds([...active])
      appendLog('Registry overview refreshed'); setRegStatus('Registry overview refreshed')
    } catch (error) { const msg = normaliseError(error); setOverviewError(msg); setRegStatus(`Refresh failed: ${msg}`) }
    finally { setOverviewLoading(false) }
  }

  async function checkDeployer() {
    try {
      setDeployerLoading(true); setDeployerError('')
      if (!deployerAddress.trim()) throw new Error('Deployer address is required')
      const { registry } = await getRegistryContract()
      const isAuthorised = await registry.authorisedDeployers(deployerAddress.trim())
      setDeployerAuthorised(Boolean(isAuthorised))
      appendLog(`Deployer ${deployerAddress.trim()} is ${isAuthorised ? 'authorised' : 'not authorised'}`)
      setRegStatus(`Deployer is ${isAuthorised ? 'authorised' : 'not authorised'}`)
    } catch (error) { const msg = normaliseError(error); setDeployerError(msg); setRegStatus(`Deployer check failed: ${msg}`) }
    finally { setDeployerLoading(false) }
  }

  const isDeployerSelf = deployerAddress.trim().toLowerCase() === adminAddress.toLowerCase()

  async function updateDeployer(allow: boolean) {
    try {
      setDeployerLoading(true); setDeployerError('')
      if (!deployerAddress.trim()) throw new Error('Deployer address is required')
      if (!allow && isDeployerSelf) throw new Error('Cannot revoke your own admin deployer permissions')
      const { provider, address, registry } = await getRegistryContract()
      const nonce = await provider.getTransactionCount(address, 'pending')
      const tx = allow ? await registry.authoriseDeployer(deployerAddress.trim(), { nonce }) : await registry.revokeDeployer(deployerAddress.trim(), { nonce })
      appendLog(`${allow ? 'Authorise' : 'Revoke'} deployer tx: ${tx.hash}`)
      await tx.wait(); setDeployerAuthorised(allow); setRegStatus(`Deployer ${allow ? 'authorised' : 'revoked'}`)
      await refreshRegistryOverview()
    } catch (error) { const msg = normaliseError(error); setDeployerError(msg); setRegStatus(`Deployer update failed: ${msg}`) }
    finally { setDeployerLoading(false) }
  }

  async function registerFundOnChain() {
    try {
      setRegisterLoading(true); setRegisterError('')
      if (!registerVault.trim()) throw new Error('Vault address is required')
      if (!registerComptroller.trim()) throw new Error('Comptroller address is required')
      if (!registerManager.trim()) throw new Error('Manager address is required')
      if (!registerDenomination.trim()) throw new Error('Denomination asset is required')
      if (!registerFundName.trim()) throw new Error('Fund name is required')
      if (!registerShareSymbol.trim()) throw new Error('Share symbol is required')
      const { provider, address, registry } = await getRegistryContract()
      const nonce = await provider.getTransactionCount(address, 'pending')
      const tx = await registry.registerFund(registerVault.trim(), registerComptroller.trim(), registerManager.trim(), registerDenomination.trim(), registerFundName.trim(), registerShareSymbol.trim(), { nonce })
      appendLog(`Register fund tx: ${tx.hash}`); await tx.wait(); setRegStatus('Fund registered')
      await refreshRegistryOverview(); await loadFundInfo(registerVault.trim())
    } catch (error) { const msg = normaliseError(error); setRegisterError(msg); setRegStatus(`Register failed: ${msg}`) }
    finally { setRegisterLoading(false) }
  }

  async function setFundActive(vault: string, active: boolean) {
    try {
      setFundLookupLoading(true); setFundLookupError('')
      const targetVault = vault.trim() || selectedFundVault.trim()
      if (!targetVault) throw new Error('Vault address is required')
      const { provider, address, registry } = await getRegistryContract()
      const nonce = await provider.getTransactionCount(address, 'pending')
      const tx = active ? await registry.reactivateFund(targetVault, { nonce }) : await registry.deactivateFund(targetVault, { nonce })
      appendLog(`${active ? 'Reactivate' : 'Deactivate'} tx: ${tx.hash}`); await tx.wait()
      setRegStatus(`Fund ${active ? 'reactivated' : 'deactivated'}`)
      await refreshRegistryOverview(); await loadFundInfo(targetVault)
    } catch (error) { const msg = normaliseError(error); setFundLookupError(msg); setRegStatus(`Fund status update failed: ${msg}`) }
    finally { setFundLookupLoading(false) }
  }

  async function loadFundInfo(vaultAddress?: string) {
    try {
      setFundLookupLoading(true); setFundLookupError('')
      const targetVault = (vaultAddress || selectedFundVault).trim()
      if (!targetVault) throw new Error('Vault address is required')
      const { registry } = await getRegistryContract()
      const fi = await registry.getFundInfo(targetVault)
      setSelectedFundVault(targetVault)
      setSelectedFundInfo({ manager: fi.manager, vault: fi.vault, comptroller: fi.comptroller, denominationAsset: fi.denominationAsset, fundName: fi.fundName, shareSymbol: fi.shareSymbol, inceptionTimestamp: fi.inceptionTimestamp, isActive: fi.isActive })
      appendLog(`Loaded fund info for ${targetVault}`); setRegStatus('Fund info loaded')
    } catch (error) { const msg = normaliseError(error); setFundLookupError(msg); setRegStatus(`Load fund failed: ${msg}`) }
    finally { setFundLookupLoading(false) }
  }

  async function loadManagerFunds() {
    try {
      setDiscoveryLoading(true); setDiscoveryError('')
      if (!managerQueryAddress.trim()) throw new Error('Manager address is required')
      const { registry } = await getRegistryContract()
      const funds = await registry.getFundsByManager(managerQueryAddress.trim())
      setManagerFunds([...funds]); appendLog(`Loaded ${funds.length} fund(s) for manager ${managerQueryAddress.trim()}`); setRegStatus('Manager funds loaded')
    } catch (error) { const msg = normaliseError(error); setDiscoveryError(msg); setRegStatus(`Manager query failed: ${msg}`) }
    finally { setDiscoveryLoading(false) }
  }

  async function loadPaginatedFunds() {
    try {
      setDiscoveryLoading(true); setDiscoveryError('')
      const { registry } = await getRegistryContract()
      const funds = await registry.getFundsPaginated(paginationOffset, paginationLimit)
      setPaginatedFunds([...funds]); appendLog(`Loaded paginated funds: offset ${paginationOffset}, limit ${paginationLimit}`); setRegStatus('Paginated funds loaded')
    } catch (error) { const msg = normaliseError(error); setDiscoveryError(msg); setRegStatus(`Pagination query failed: ${msg}`) }
    finally { setDiscoveryLoading(false) }
  }

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 text-[10px] font-bold uppercase tracking-wide">Part 2</span>
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Fund Registry</h2>
            <div className="relative group/tip shrink-0">
              <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-gray-200 dark:bg-gray-600 text-[10px] font-bold text-gray-500 dark:text-gray-300 cursor-help" aria-label="What is Fund Registry?">?</span>
              <div role="tooltip" className="invisible group-hover/tip:visible absolute left-0 top-full mt-2 w-72 px-3 py-2 text-xs text-white bg-gray-900 dark:bg-gray-700 rounded-lg shadow-lg z-50 pointer-events-none">
                The Fund Registry is the on-chain contract that tracks all deployed funds. Follow the numbered steps below in order.
                <span className="absolute left-4 bottom-full w-0 h-0 border-x-4 border-x-transparent border-b-4 border-b-gray-900 dark:border-b-gray-700"></span>
              </div>
            </div>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">Authorise deployers, register funds, and manage active fund lifecycle.</p>
        </div>
        <div className="hidden sm:flex gap-3">
          <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700 px-3 py-1.5">
            <div className="text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">Signer</div>
            <div className="text-xs font-medium text-gray-900 dark:text-white">{shortAddress(signerAddress)}</div>
          </div>
          <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700 px-3 py-1.5">
            <div className="text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">Funds</div>
            <div className="text-xs font-medium text-gray-900 dark:text-white">{fundCount}</div>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {/* Step guide */}
        <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-4">
          <div className="text-sm font-semibold text-blue-800 dark:text-blue-300 mb-1">Quick guide</div>
          <p className="text-xs text-blue-600 dark:text-blue-400 mb-2">Make sure you have completed <span className="font-semibold">Part 1 — Blockchain Setup</span> first.</p>
          <ol className="text-xs text-blue-700 dark:text-blue-400 space-y-0.5 list-decimal list-inside">
            <li>Enter the registry address and click <span className="font-semibold">"Connect"</span> — it will also load the overview automatically.</li>
            <li>Review the registry overview — owner, fund count, and active funds.</li>
            <li>Authorise deployer addresses so they can register new funds.</li>
            <li>Register funds manually (if needed) or inspect existing ones.</li>
            <li>Use discovery queries to search funds by manager or browse paginated lists.</li>
          </ol>
        </div>

        {/* Connection + Overview */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold shrink-0">1</span>
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-white">Registry connection</h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400">RPC and private key are shared from <span className="font-medium text-gray-700 dark:text-gray-300">Blockchain Setup</span> above.</p>
                </div>
              </div>
              {signerAddress ? (
                <span className="text-xs px-2 py-1 rounded bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300 border border-green-100 dark:border-green-800 font-medium">{signerAddress.slice(0, 6)}…{signerAddress.slice(-4)}</span>
              ) : (
                <span className="text-xs px-2 py-1 rounded bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-gray-600">Not connected</span>
              )}
            </div>
            <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Registry address</label>
            <input className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700" value={registryAddress} onChange={e => setRegistryAddress(e.target.value)} placeholder="0x..." /></div>
            <div className="flex gap-2 mt-4">
              <button onClick={connectLocalSigner} disabled={connectingLoading} className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-60 transition-all duration-150">{connectingLoading ? 'Working...' : 'Connect'}</button>
              <button onClick={clearConnection} disabled={connectingLoading} className="px-4 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-60 transition-all duration-150">Clear</button>
              <button onClick={refreshRegistryOverview} disabled={overviewLoading || !registryAddress.trim()} className="px-4 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-60 transition-all duration-150" title="Refresh registry data">{overviewLoading ? 'Loading...' : '↻ Refresh'}</button>
            </div>
            {connectionError && <div className="mt-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-md px-3 py-2">{connectionError}</div>}
          </div>

          <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
            <div className="flex items-center gap-2 mb-1"><span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold shrink-0">2</span><h3 className="text-base font-semibold text-gray-900 dark:text-white">Registry overview</h3></div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 ml-8">Auto-populated when you click "Connect". Use ↻ Refresh to reload.</p>
            {overviewError && <div className="mb-3 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-md px-3 py-2">{overviewError}</div>}
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3"><div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">Owner</div><div className="mt-1 text-sm font-medium text-gray-900 dark:text-white break-all">{ownerAddress || '—'}</div></div>
              <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3"><div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">Fund count</div><div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">{fundCount}</div></div>
            </div>
            <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Active funds</div>
            <div className="space-y-2 max-h-44 overflow-auto">
              {activeFunds.length ? activeFunds.map((vault, index) => (
                <button key={`${vault}-${index}`} onClick={() => loadFundInfo(vault)} className={`w-full text-left rounded-md border p-3 cursor-pointer transition-all duration-150 ${selectedFundVault.toLowerCase() === vault.toLowerCase() ? 'border-blue-400 dark:border-blue-500 bg-blue-50 dark:bg-blue-900/30 ring-1 ring-blue-300 dark:ring-blue-600' : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 hover:border-gray-300 dark:hover:border-gray-500'}`}>
                  <div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">Active fund #{index + 1}</div>
                  <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white break-all">{vault}</div>
                  {selectedFundVault.toLowerCase() === vault.toLowerCase() && <div className="mt-1 text-[10px] text-blue-600 dark:text-blue-400 font-medium">Selected — see Fund lookup below</div>}
                </button>
              )) : <div className="rounded-md border border-dashed border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 p-6 text-sm text-gray-500 dark:text-gray-400 text-center">No active funds loaded.</div>}
            </div>
          </div>
        </div>

        {/* Deployer + Registration */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
            <div className="flex items-center gap-2 mb-1"><span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold shrink-0">3</span><h3 className="text-base font-semibold text-gray-900 dark:text-white">Deployer admin</h3></div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 ml-8">Grant or revoke deployer permissions. Defaults to your admin address.</p>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Deployer address</label>
            <input className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700" value={deployerAddress} onChange={e => setDeployerAddress(e.target.value)} placeholder="0x..." />
            <div className="flex flex-wrap gap-2 mt-4">
              <button onClick={checkDeployer} disabled={deployerLoading || !registryAddress.trim()} className="px-4 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-60 transition-all duration-150">{deployerLoading ? 'Working...' : 'Check'}</button>
              <button onClick={() => updateDeployer(true)} disabled={deployerLoading || !registryAddress.trim()} className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-60 transition-all duration-150">Authorise</button>
              <div className="relative group/revoke">
                <button onClick={() => updateDeployer(false)} disabled={deployerLoading || !registryAddress.trim() || isDeployerSelf} className="px-4 py-2 text-sm font-medium bg-red-600 text-white rounded-md hover:bg-red-700 disabled:opacity-60 transition-all duration-150">Revoke</button>
                {isDeployerSelf && <div role="tooltip" className="invisible group-hover/revoke:visible absolute left-0 top-full mt-2 w-52 px-3 py-2 text-xs text-white bg-gray-900 dark:bg-gray-700 rounded-lg shadow-lg z-50 pointer-events-none">You cannot revoke your own admin deployer permissions.<span className="absolute left-4 bottom-full w-0 h-0 border-x-4 border-x-transparent border-b-4 border-b-gray-900 dark:border-b-gray-700"></span></div>}
              </div>
            </div>
            {deployerError && <div className="mt-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-md px-3 py-2">{deployerError}</div>}
            <div className="mt-4 rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3 text-sm text-gray-700 dark:text-gray-300">Deployer status: {deployerAuthorised === null ? 'Not checked' : deployerAuthorised ? 'Authorised ✓' : 'Not authorised'}</div>
          </div>

          <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
            <div className="flex items-center gap-2 mb-1"><span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold shrink-0">4</span><h3 className="text-base font-semibold text-gray-900 dark:text-white">Manual fund registration</h3></div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 ml-8">Register a fund directly on-chain. Fill in all six fields and click "Register fund".</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {([['Vault', registerVault, setRegisterVault], ['Comptroller', registerComptroller, setRegisterComptroller], ['Manager', registerManager, setRegisterManager], ['Denomination asset', registerDenomination, setRegisterDenomination], ['Fund name', registerFundName, setRegisterFundName], ['Share symbol', registerShareSymbol, setRegisterShareSymbol]] as [string, string, (v: string) => void][]).map(([label, val, setter]) => (
                <div key={label}><label className="block text-sm font-medium text-gray-700 dark:text-gray-300">{label}</label><input className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700" value={val} onChange={e => setter(e.target.value)} placeholder={label.startsWith('Fund') || label === 'Share symbol' ? label : '0x...'} /></div>
              ))}
            </div>
            <div className="mt-4"><button onClick={registerFundOnChain} disabled={registerLoading || !registryAddress.trim()} className="px-4 py-2 text-sm font-medium bg-green-600 text-white rounded-md hover:bg-green-700 disabled:opacity-60 transition-all duration-150">{registerLoading ? 'Working...' : 'Register fund'}</button></div>
            {registerError && <div className="mt-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-md px-3 py-2">{registerError}</div>}
          </div>
        </div>

        {/* Fund lookup + Discovery */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
            <div className="flex items-center gap-2 mb-1"><span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold shrink-0">5</span><h3 className="text-base font-semibold text-gray-900 dark:text-white">Fund lookup and lifecycle</h3></div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 ml-8">Paste a vault address to inspect its on-chain details.</p>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Vault address</label>
            <input className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700" value={selectedFundVault} onChange={e => setSelectedFundVault(e.target.value)} placeholder="0x..." />
            <div className="flex flex-wrap gap-2 mt-4">
              <button onClick={() => loadFundInfo()} disabled={fundLookupLoading || !registryAddress.trim()} className="px-4 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-60 transition-all duration-150">{fundLookupLoading ? 'Loading...' : 'Load info'}</button>
              <button onClick={() => setFundActive(selectedFundVault, false)} disabled={fundLookupLoading || !registryAddress.trim()} className="px-4 py-2 text-sm font-medium bg-red-600 text-white rounded-md hover:bg-red-700 disabled:opacity-60 transition-all duration-150">Deactivate</button>
              <button onClick={() => setFundActive(selectedFundVault, true)} disabled={fundLookupLoading || !registryAddress.trim()} className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-60 transition-all duration-150">Reactivate</button>
            </div>
            {fundLookupError && <div className="mt-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-md px-3 py-2">{fundLookupError}</div>}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
              {([['Fund name', selectedFundInfo.fundName], ['Share symbol', selectedFundInfo.shareSymbol], ['Manager', selectedFundInfo.manager], ['Active', selectedFundInfo.vault ? (selectedFundInfo.isActive ? 'Yes' : 'No') : null]] as [string, string | null][]).map(([label, val]) => (
                <div key={label} className="rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3"><div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</div><div className="mt-1 text-sm font-medium text-gray-900 dark:text-white break-all">{val || '—'}</div></div>
              ))}
              {([['Vault', selectedFundInfo.vault], ['Comptroller', selectedFundInfo.comptroller], ['Denomination asset', selectedFundInfo.denominationAsset]] as [string, string][]).map(([label, val]) => (
                <div key={label} className="rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3 md:col-span-2"><div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</div><div className="mt-1 text-sm font-medium text-gray-900 dark:text-white break-all">{val || '—'}</div></div>
              ))}
              <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3 md:col-span-2"><div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">Inception</div><div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">{selectedFundInfo.vault ? formatRegistryTimestamp(selectedFundInfo.inceptionTimestamp) : '—'}</div></div>
            </div>
          </div>

          <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
            <div className="flex items-center gap-2 mb-1"><span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold shrink-0">6</span><h3 className="text-base font-semibold text-gray-900 dark:text-white">Discovery queries</h3></div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 ml-8">Search funds by manager or browse paginated lists.</p>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Manager address</label>
            <input className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700" value={managerQueryAddress} onChange={e => setManagerQueryAddress(e.target.value)} placeholder="0x..." />
            <div className="flex gap-2 mt-3"><button onClick={loadManagerFunds} disabled={discoveryLoading || !registryAddress.trim()} className="px-4 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-60 transition-all duration-150">{discoveryLoading ? 'Loading...' : 'Load manager funds'}</button></div>
            {discoveryError && <div className="mt-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-md px-3 py-2">{discoveryError}</div>}
            <div className="mt-4 space-y-2 max-h-36 overflow-auto">
              {managerFunds.length ? managerFunds.map((vault, index) => (
                <button key={`${vault}-${index}`} onClick={() => loadFundInfo(vault)} className={`w-full text-left rounded-md border p-3 cursor-pointer transition-all duration-150 ${selectedFundVault.toLowerCase() === vault.toLowerCase() ? 'border-blue-400 dark:border-blue-500 bg-blue-50 dark:bg-blue-900/30 ring-1 ring-blue-300 dark:ring-blue-600' : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 hover:border-gray-300 dark:hover:border-gray-500'}`}><div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">Manager fund #{index + 1}</div><div className="mt-1 text-sm font-medium text-gray-900 dark:text-white break-all">{vault}</div>{selectedFundVault.toLowerCase() === vault.toLowerCase() && <div className="mt-1 text-[10px] text-blue-600 dark:text-blue-400 font-medium">Selected</div>}</button>
              )) : <div className="rounded-md border border-dashed border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 p-4 text-sm text-gray-500 dark:text-gray-400 text-center">No manager funds loaded.</div>}
            </div>
            <div className="grid grid-cols-2 gap-3 mt-5">
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Offset</label><input className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700" type="number" value={paginationOffset} onChange={e => setPaginationOffset(Number(e.target.value))} /></div>
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Limit</label><input className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700" type="number" value={paginationLimit} onChange={e => setPaginationLimit(Number(e.target.value))} /></div>
            </div>
            <div className="mt-3"><button onClick={loadPaginatedFunds} disabled={discoveryLoading || !registryAddress.trim()} className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 disabled:opacity-60 transition-all duration-150">{discoveryLoading ? 'Loading...' : 'Load paginated funds'}</button></div>
            <div className="mt-4 space-y-2 max-h-36 overflow-auto">
              {paginatedFunds.length ? paginatedFunds.map((vault, index) => (
                <button key={`${vault}-${index}`} onClick={() => loadFundInfo(vault)} className={`w-full text-left rounded-md border p-3 cursor-pointer transition-all duration-150 ${selectedFundVault.toLowerCase() === vault.toLowerCase() ? 'border-blue-400 dark:border-blue-500 bg-blue-50 dark:bg-blue-900/30 ring-1 ring-blue-300 dark:ring-blue-600' : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 hover:border-gray-300 dark:hover:border-gray-500'}`}><div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">Result #{index + 1}</div><div className="mt-1 text-sm font-medium text-gray-900 dark:text-white break-all">{vault}</div>{selectedFundVault.toLowerCase() === vault.toLowerCase() && <div className="mt-1 text-[10px] text-blue-600 dark:text-blue-400 font-medium">Selected</div>}</button>
              )) : <div className="rounded-md border border-dashed border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 p-4 text-sm text-gray-500 dark:text-gray-400 text-center">No paginated results loaded.</div>}
            </div>
          </div>
        </div>

        {/* Status / log */}
        <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div><div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Status</div><div className="text-sm text-gray-900 dark:text-white rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3">{regStatus}</div></div>
            <div><div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Activity log</div><pre className="p-3 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded text-xs text-gray-900 dark:text-white max-h-48 overflow-auto whitespace-pre-wrap">{activityLog || '—'}</pre></div>
          </div>
        </div>
      </div>
    </div>
  )
}
