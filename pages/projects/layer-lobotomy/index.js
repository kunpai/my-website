import React from 'react';
import Seo from '@/components/seo';
import LayerLobotomy from '@/components/layerLobotomy';

export default function LayerLobotomyPage() {
    return (
        <>
            <Seo
                title="Layer Lobotomy"
                path="/projects/layer-lobotomy"
                description="Break Gemma 3 270M one transformer layer at a time and compare normal and broken output side by side. Runs entirely in your browser via Rust and WebAssembly."
            />
            <LayerLobotomy />
        </>
    );
}
